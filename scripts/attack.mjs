// Scrub attack lab: each bad route must be blocked by a named gate.
// Runs against live Stellar testnet deployments in deployments.json.
// Most scenarios are simulations (no state change); pause/staleness
// scenarios toggle our own admin config and restore it immediately.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, getDeployer, invoke, simulate,
  scBytes, scU32, scU64, scI128, scBool, scStruct, scVec, proofToScVal, signersScVal,
} from "./lib.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const C = deployments.contracts;
const deployer = await getDeployer();
const src = deployer.publicKey();
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from((deployments.evmVaultV2 || deployments.evmVault).slice(2), "hex")]);
const attestor = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/attestor.json"), "utf8"));
const attestor2 = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/attestor2.json"), "utf8"));
function twoSigners(valuation, commitmentBuf) {
  return signersScVal([1, 2].map((id) => {
    const key = id === 1 ? attestor : attestor2;
    return { id, publicKeyHex: key.publicKey, signature: ml_dsa65.sign(reportMessage(7, valuation, commitmentBuf, id), Buffer.from(key.secretKey, "hex")) };
  }));
}
const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const results = [];
let proofCache = null;
async function cachedProof() {
  proofCache ??= await generateReservesProof(REPORT);
  return proofCache;
}

function record(name, gate, expected, sim) {
  const raw = sim.error || JSON.stringify(sim.value ?? null);
  const detail = /Error\(Crypto, InvalidInput\)/.test(raw)
    ? "ML-DSA-65 signature invalid: host verifier trapped (CAP-87), transaction failed, no error code by design"
    : raw;
  const pass = expected.test(detail);
  results.push({ name, gate, expected: String(expected), result: pass ? "BLOCKED" : "NOT BLOCKED", detail: detail.slice(0, 300) });
  console.log(`${pass ? "BLOCKED" : "NOT BLOCKED"}  ${name}  [gate: ${gate}]  ${detail.slice(0, 160)}`);
  return pass;
}

const REPORT = {
  balances: ["500000", "400000", "300000", "200000", "100000", "50000", "25000", "25000"],
  liabilities: "1000000", salt: "12345678901234567890", epoch: "7", min_ratio_bps: "15000",
};
function reportMessage(epoch, valuation, commitmentBuf, attestorId) {
  const e = Buffer.alloc(8); e.writeBigUInt64BE(BigInt(epoch));
  const v = Buffer.alloc(16);
  v.writeBigInt64BE(BigInt(valuation) >> 64n, 0);
  v.writeBigUInt64BE(BigInt(valuation) & ((1n << 64n) - 1n), 8);
  const a = Buffer.alloc(4); a.writeUInt32BE(attestorId);
  const r = Buffer.alloc(4); r.writeUInt32BE(15000);
  return Buffer.concat([Buffer.from("ROUTER:REPORT:V1"), e, v, commitmentBuf, a, r]);
}
function routeMessage(amount, destDomain, vaultBuf, nonce, expiry, attestationIdBuf, railValue = 0) {
  const amt = Buffer.alloc(16);
  amt.writeBigInt64BE(BigInt(amount) >> 64n, 0);
  amt.writeBigUInt64BE(BigInt(amount) & ((1n << 64n) - 1n), 8);
  const d = Buffer.alloc(4); d.writeUInt32BE(destDomain);
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(nonce));
  const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(expiry));
  const rail = Buffer.alloc(4); rail.writeUInt32BE(railValue);
  return Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), amt, d, vaultBuf, n, x, attestationIdBuf, rail]);
}
function routeArgs({ amount = 10_000_000, nonce = 900, expiry = Math.floor(Date.now() / 1000) + 1800, rail = 0, flipSig = false, attestationId = deployments.attestationId, destDomain = 6, vault = vault32 }) {
  const idBuf = Buffer.from(attestationId, "hex");
  const msg = routeMessage(amount, destDomain, vault, nonce, expiry, idBuf, rail);
  const sig = Buffer.from(ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex")));
  if (flipSig) sig[100] ^= 1;
  const req = scStruct({
    amount: scI128(amount), dest_domain: scU32(destDomain), vault: scBytes(vault),
    nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(rail),
  });
  return [scBytes(idBuf), req, scBytes(sig)];
}


// Refresh a live epoch-7 attestation so route scenarios reach their own
// gate (headline attestation may be past its 1h TTL by the time this runs).
async function refreshAttestation() {
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
  const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
  const valuation = BigInt(read.value.price) / 10_000_000n;
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const { proof, publicSignals } = await cachedProof();
  const report = scStruct({ epoch: scU64(7), valuation_price: scI128(valuation), commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000) });
  const signals = scVec(publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex"))));
  const r = await invoke(deployer, C.router, "submit_attestation", [twoSigners(valuation, commitmentBuf), report, proofToScVal(proof), signals], "attack setup: fresh epoch-7 attestation");
  deployments.attestationId = Buffer.from(r.value).toString("hex");
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
  console.log("fresh attestation", deployments.attestationId, "valuation", valuation.toString());
}
async function waitReflectorAge(minAge) {
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
  for (;;) {
    const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
    const age = Math.floor(Date.now() / 1000) - Number(read.value.timestamp);
    console.log("reflector BTC age", age, "s (need >", minAge, ")");
    if (age > minAge) return;
    await new Promise((r) => setTimeout(r, 15000));
  }
}
await refreshAttestation();

// 1. Reserves below liabilities: circuit cannot produce a proof.
try {
  await generateReservesProof({ ...REPORT, liabilities: "2000000" });
  record("reserves below liabilities", "ZK reserves proof", /unsatisfiable|constraint/i, { value: "proof generated (BAD)" });
} catch (e) {
  record("reserves below liabilities", "ZK reserves proof", /Assert Failed[\s\S]*Reserves/, { error: `proof generation failed: ${e.message}` });
}

// 2. Proof for a different report: commitment mismatch.
{
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const { proof, publicSignals } = await cachedProof();
  const wrongCommitment = Buffer.from(commitmentBuf); wrongCommitment[0] ^= 1;
  const valuation = 457_000_000_000n;
  const msg = reportMessage(7, valuation, wrongCommitment, 1);
  const sig = ml_dsa65.sign(msg, Buffer.from(attestor.secretKey, "hex"));
  const report = scStruct({
    epoch: scU64(7), valuation_price: scI128(valuation),
    commitment: scBytes(wrongCommitment), min_ratio_bps: scU32(15000),
  });
  const signals = scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex"))));
  const sim = await simulate(C.router, "submit_attestation", [
    twoSigners(valuation, wrongCommitment), report, proofToScVal(proof), signals,
  ], src);
  record("proof bound to a different report", "ZK proof bound to signed report (CommitmentMismatch #3)", /Error\(Contract, #3\)/, sim);
}

// 3. One oracle agrees: attest with a bad valuation, route must fail quorum.
{
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const { proof, publicSignals } = await cachedProof();
  const badValuation = 300_000_000_000n; // BTC/USD 30000, far from market
  const msg = reportMessage(8, badValuation, commitmentBuf, 1);
  const sig = ml_dsa65.sign(msg, Buffer.from(attestor.secretKey, "hex"));
  const report = scStruct({
    epoch: scU64(8), valuation_price: scI128(badValuation),
    commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000),
  });
  const signals = scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex"))));
  // public signals epoch is 7, report epoch 8 would mismatch; use epoch 7 report with bad valuation
  const msg7 = reportMessage(7, badValuation, commitmentBuf, 1);
  const sig7 = ml_dsa65.sign(msg7, Buffer.from(attestor.secretKey, "hex"));
  const report7 = scStruct({
    epoch: scU64(7), valuation_price: scI128(badValuation),
    commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000),
  });
  const r = await invoke(deployer, C.router, "submit_attestation", [
    twoSigners(badValuation, commitmentBuf), report7, proofToScVal(proof), signals,
  ], "attack setup: attest bad valuation");
  const badId = Buffer.from(r.value).toString("hex");
  const sim = await simulate(C.router, "route", routeArgs({ attestationId: badId, nonce: 901 }), src);
  record("valuation no oracle agrees with", "oracle quorum (QuorumFailed #4)", /Error\(Contract, #4\)/, sim);
}

// Restore a good attestation (same ID, live valuation) so later route
// scenarios reach their own gate instead of failing quorum first.
{
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"),
    StellarSdk.xdr.ScVal.scvSymbol("BTC"),
  ]);
  const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
  const valuation = BigInt(read.value.price) / 10_000_000n;
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const { proof, publicSignals } = await cachedProof();
  const report = scStruct({ epoch: scU64(7), valuation_price: scI128(valuation), commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000) });
  const signals = scVec(publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex"))));
  await invoke(deployer, C.router, "submit_attestation", [twoSigners(valuation, commitmentBuf), report, proofToScVal(proof), signals], "attack setup: restore good attestation");
}

// 4. Stale readings: tighten our own staleness bound to 1s, route, restore.
{
  await waitReflectorAge(75);
  await invoke(deployer, C.quorum, "set_limits", [scU64(60), scU32(50)], "attack setup: staleness 60s");
  try {
    const sim = await simulate(C.router, "route", routeArgs({ nonce: 902 }), src);
    record("stale oracle readings", "oracle quorum staleness (StaleOracle #5)", /Error\(Contract, #5\)/, sim);
  } finally {
    await invoke(deployer, C.quorum, "set_limits", [scU64(10800), scU32(50)], "attack cleanup: restore staleness");
  }
}

// 5. Flipped treasurer signature: ML-DSA verify traps, no error code.
{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: 903, flipSig: true }), src);
  record("flipped treasurer signature", "ML-DSA-65 authorization (host trap, CAP-87)", /Error\(Crypto|InvalidSignature|trap/i, sim);
}

// 6. Replayed nonce (last consumed nonce from the real CCTP route).
{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: (deployments.nextNonce || 2) - 1 }), src);
  record("replayed route nonce", "policy/replay (NonceUsed #6)", /Error\(Contract, #6\)/, sim);
}

// 7. Expired route authorization.
{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: 904, expiry: Math.floor(Date.now() / 1000) - 60 }), src);
  record("expired route authorization", "ML-DSA route expiry (Expired #7)", /Error\(Contract, #7\)/, sim);
}

// 8. Over policy cap (cap is 100 USDC).
{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: 905, amount: 1_010_000_000 }), src);
  record("amount over policy cap", "policy limit (PolicyLimit #8)", /Error\(Contract, #8\)/, sim);
}

// 9. Circuit breaker paused.
{
  await invoke(deployer, C.router, "pause", [], "attack setup: pause");
  try {
    const sim = await simulate(C.router, "route", routeArgs({ nonce: 906 }), src);
    record("route while paused", "circuit breaker (Paused #9)", /Error\(Contract, #9\)/, sim);
  } finally {
    await invoke(deployer, C.router, "unpause", [], "attack cleanup: unpause");
  }
}

// 10. Peg gate: tighten band to 1bp, route must fail PegBroken, restore.
{
  await invoke(deployer, C.quorum, "set_peg_limits", [scU32(1), scU64(43200)], "attack setup: peg band 1bp");
  try {
    const sim = await simulate(C.router, "route", routeArgs({ nonce: 910 }), src);
    record("USDC peg broken", "peg gate (PegBroken #19)", /Error\(Contract, #19\)/, sim);
  } finally {
    await invoke(deployer, C.quorum, "set_peg_limits", [scU32(100), scU64(43200)], "attack cleanup: restore peg band");
  }
}

// 11. Only one attestor signature (2-of-3 threshold).
{
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const { proof, publicSignals } = await cachedProof();
  const valuation = 457_000_000_000n;
  const report = scStruct({ epoch: scU64(7), valuation_price: scI128(valuation), commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000) });
  const signals = scVec(publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex"))));
  const one = signersScVal([{ id: 1, publicKeyHex: attestor.publicKey, signature: ml_dsa65.sign(reportMessage(7, valuation, commitmentBuf, 1), Buffer.from(attestor.secretKey, "hex")) }]);
  const sim = await simulate(C.router, "submit_attestation", [one, report, proofToScVal(proof), signals], src);
  record("only one attestor signature", "2-of-3 threshold (ThresholdNotMet #20)", /Error\(Contract, #20\)/, sim);
}

// 12-13. Allowlists.
{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: 911, destDomain: 99 }), src);
  record("destination not allowlisted", "policy allowlist (DestinationNotAllowed #13)", /Error\(Contract, #13\)/, sim);
  const badVault = Buffer.concat([Buffer.alloc(12), Buffer.from("000000000000000000000000000000000000dEaD", "hex")]);
  const sim2 = await simulate(C.router, "route", routeArgs({ nonce: 912, vault: badVault }), src);
  record("vault not allowlisted", "policy allowlist (VaultNotAllowed #14)", /Error\(Contract, #14\)/, sim2);
}

{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: 913, rail: 1 }), src);
  record("non-production rail", "rail allowlist (RailNotAllowed #22)", /Error\(Contract, #22\)/, sim);
}
deployments.attacks = results;
fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2));
const blocked = results.filter((r) => r.result === "BLOCKED").length;
console.log(`\nattack lab: ${blocked}/${results.length} blocked by a named gate`);
if (blocked !== results.length) process.exit(1);
