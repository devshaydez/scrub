// Scrub end-to-end demo on Stellar testnet.
// Usage: node scripts/demo.mjs [setup|quorum|attest|route-cctp|all]
// Every step prints its tx hash; nothing is faked. Rail 0 (CCTP) is the
// only production rail; other rails revert RailNotAllowed #22.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ethers } from "ethers";
import {
  ROOT, getDeployer, invoke, simulate,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scStruct, scVec, proofToScVal, signersScVal,
} from "./lib.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const C = deployments.contracts;
const deployer = await getDeployer();
const save = () => fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2));

function cliKey(role) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys", `${role}.json`), "utf8"));
}
function evmAccount() {
  const p = path.join(ROOT, ".keys", "evm.json");
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  const wallet = ethers.Wallet.createRandom();
  const rec = { address: wallet.address, privateKey: wallet.privateKey, note: "test only, gitignored" };
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(rec), { mode: 0o600 });
  return rec;
}
const vaultEvm = process.env.VAULT_EVM_ADDRESS || deployments.evmVaultV2 || deployments.evmVault || evmAccount().address;
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(vaultEvm.slice(2), "hex")]);

// Message layouts match contracts/common and cli/README.md exactly.
function reportMessage(epoch, valuation, commitmentBuf, attestorId) {
  const e = Buffer.alloc(8); e.writeBigUInt64BE(BigInt(epoch));
  const v = Buffer.alloc(16);
  v.writeBigInt64BE(BigInt(valuation) >> 64n, 0);
  v.writeBigUInt64BE(BigInt(valuation) & ((1n << 64n) - 1n), 8);
  const a = Buffer.alloc(4); a.writeUInt32BE(attestorId);
  const r = Buffer.alloc(4); r.writeUInt32BE(15000);
  return Buffer.concat([Buffer.from("ROUTER:REPORT:V1"), e, v, commitmentBuf, a, r]);
}
function routeMessage(amount, destDomain, vaultBuf, nonce, expiry, attestationIdBuf) {
  const amt = Buffer.alloc(16);
  amt.writeBigInt64BE(BigInt(amount) >> 64n, 0);
  amt.writeBigUInt64BE(BigInt(amount) & ((1n << 64n) - 1n), 8);
  const d = Buffer.alloc(4); d.writeUInt32BE(destDomain);
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(nonce));
  const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(expiry));
  const rail = Buffer.alloc(4); rail.writeUInt32BE(0);
  return Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), amt, d, vaultBuf, n, x, attestationIdBuf, rail]);
}

async function setup() {
  const attestor = cliKey("attestor");
  let r = await invoke(deployer, C.attestorRegistry, "add_attestor",
    [scU32(1), scBytes(Buffer.from(attestor.publicKey, "hex")), scBytes(Buffer.from(ml_dsa65.sign(Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0,0,0,1]), Buffer.from(attestor.publicKey,"hex")]), Buffer.from(attestor.secretKey,"hex"))))], "registry add_attestor(1)");
  deployments.txs.add_attestor = r.hash;
  for (const id of [2, 3]) {
    const key = cliKey(`attestor${id}`);
    r = await invoke(deployer, C.attestorRegistry, "add_attestor",
      [scU32(id), scBytes(Buffer.from(key.publicKey, "hex")), scBytes(Buffer.from(ml_dsa65.sign(Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0,0,0,id]), Buffer.from(key.publicKey,"hex")]), Buffer.from(key.secretKey,"hex"))))], `registry add_attestor(${id})`);
    deployments.txs[`add_attestor_${id}`] = r.hash;
  }
  r = await invoke(deployer, C.router, "allow_destination", [scU32(6), scBool(true)], "router allow_destination(6 Base Sepolia)");
  deployments.txs.allow_destination = r.hash;
  r = await invoke(deployer, C.router, "allow_vault", [scBytes(vault32), scBool(true)], `router allow_vault(${vaultEvm})`);
  deployments.txs.allow_vault = r.hash;
  deployments.evmVault = vaultEvm;
  deployments.evmVaultNote = process.env.VAULT_EVM_ADDRESS
    ? "deployed vault contract"
    : "EOA placeholder until vault contract is deployed on Base Sepolia; CCTP mint recipient for now";
  save();
  console.log("setup done, vault", vaultEvm, deployments.evmVaultNote);
}

// Valuation asset: BTC/USD at 1e7 scale. Fetch the live Reflector reading
// and use it as the attestor report valuation; quorum then checks all
// three free readers (Reflector, RedStone, Chainlink) against it.
let valuationCache = null;
async function fetchValuation() {
  if (valuationCache) return valuationCache;
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"),
    StellarSdk.xdr.ScVal.scvSymbol("BTC"),
  ]);
  const sim = await simulate(
    "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
    "lastprice", [asset], deployer.publicKey()
  );
  if (sim.error || !sim.value) throw new Error("Reflector BTC read failed: " + sim.error);
  valuationCache = BigInt(sim.value.price) / 10_000_000n; // 14 dec -> 1e7
  console.log("valuation BTC/USD (1e7 scale):", valuationCache.toString(), "=", Number(valuationCache) / 1e7);
  return valuationCache;
}

async function quorum() {
  const valuation = await fetchValuation();
  const sim = await simulate(C.quorum, "read_quorum", [scI128(valuation)], deployer.publicKey());
  console.log("quorum read_quorum(BTC/USD valuation):", JSON.stringify(sim, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  return sim;
}

async function attest() {
  // Epochs must strictly increase on-chain (EpochReplay #24).
  const last = await simulate(C.router, "last_epoch", [], deployer.publicKey());
  if (last.error) throw new Error("last_epoch read failed: " + last.error);
  const epoch = Number(last.value) + 1;
  const REPORT = {
    balances: ["500000", "400000", "300000", "200000", "100000", "50000", "25000", "25000"],
    liabilities: "1000000",
    salt: "12345678901234567890",
    epoch: String(epoch),
    min_ratio_bps: "15000",
  };
  console.log("attesting at epoch", epoch);
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  console.log("commitment", commitmentBuf.toString("hex"));
  const { proof, publicSignals } = await generateReservesProof(REPORT);
  console.log("proof generated, publicSignals", publicSignals);
  const valuation = await fetchValuation();
  const signers = [1, 2].map((id) => {
    const key = cliKey(id === 1 ? "attestor" : `attestor${id}`);
    const msg = reportMessage(epoch, valuation, commitmentBuf, id);
    const signature = ml_dsa65.sign(msg, Buffer.from(key.secretKey, "hex"));
    console.log(`attestor ${id} signed ML-DSA-65, local verify`, ml_dsa65.verify(signature, msg, Buffer.from(key.publicKey, "hex")));
    return { id, publicKeyHex: key.publicKey, signature };
  });
  const report = scStruct({
    epoch: scU64(epoch),
    valuation_price: scI128(valuation),
    commitment: scBytes(commitmentBuf),
    min_ratio_bps: scU32(15000),
  });
  const signals = scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex"))));
  const sim = await simulate(C.router, "submit_attestation", [
    signersScVal(signers), report, proofToScVal(proof), signals,
  ], deployer.publicKey());
  console.log("submit_attestation simulate:", JSON.stringify(sim, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  if (sim.error) throw new Error("attest simulation failed: " + sim.error);
  const r = await invoke(deployer, C.router, "submit_attestation", [
    signersScVal(signers), report, proofToScVal(proof), signals,
  ], "[1/5] submit_attestation (2-of-3 attestors + ZK proof)");
  const attestationId = Buffer.from(r.value).toString("hex");
  console.log("attestation_id", attestationId, "cpu", r.cpu);
  deployments.txs.attest = r.hash;
  deployments.attestationId = attestationId;
  deployments.cpu = { ...(deployments.cpu || {}), submit_attestation: r.cpu };
  save();
  return attestationId;
}

async function route(rail, amountStroops = 10_000_000) {
  if (!deployments.attestationId) throw new Error("run attest first");
  const attestationIdBuf = Buffer.from(deployments.attestationId, "hex");
  const nonce = deployments.nextNonce || 1;
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const treasurer = cliKey("treasurer");
  const msg = routeMessage(amountStroops, 6, vault32, nonce, expiry, attestationIdBuf);
  const sig = ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex"));
  console.log("route signed ML-DSA-65, local verify", ml_dsa65.verify(sig, msg, Buffer.from(treasurer.publicKey, "hex")));
  const req = scStruct({
    amount: scI128(amountStroops),
    dest_domain: scU32(6),
    vault: scBytes(vault32),
    nonce: scU64(nonce),
    expiry: scU64(expiry),
    rail: scU32(rail),
  });
  if (rail !== 0) throw new Error("only rail 0 (CCTP) is a production rail; other rails revert RailNotAllowed #22");
  const label = "[2-4/5] route via CCTP (quorum + ML-DSA + policy, real burn)";
  const sim = await simulate(C.router, "route", [scBytes(attestationIdBuf), req, scBytes(Buffer.from(sig))], deployer.publicKey());
  console.log("route simulate:", JSON.stringify(sim, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  if (sim.error) throw new Error("route simulation failed: " + sim.error);
  const r = await invoke(deployer, C.router, "route", [scBytes(attestationIdBuf), req, scBytes(Buffer.from(sig))], label);
  const routeId = Buffer.from(r.value).toString("hex");
  console.log("route_id", routeId, "cpu", r.cpu);
  deployments.nextNonce = nonce + 1;
  deployments.txs.cctpBurn = r.hash;
  deployments.routeId = routeId;
  deployments.cpu = { ...(deployments.cpu || {}), [`route_rail_${rail}`]: r.cpu };
  save();
  return routeId;
}

const cmd = process.argv[2] || "all";
if (cmd === "setup") await setup();
else if (cmd === "quorum") await quorum();
else if (cmd === "attest") await attest();
else if (cmd === "route-cctp") await route(0, Number(process.env.AMOUNT_STROOPS || 10_000_000));
else if (cmd === "all") {
  await setup();
  await quorum();
  await attest();
  console.log("RESULT: setup + quorum + attest complete. Run route-cctp after funding the router with testnet USDC (scripts/fund-usdc.mjs) to burn via CCTP.");
} else throw new Error("unknown command " + cmd);
