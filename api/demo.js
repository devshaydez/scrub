// Hosted judge demo backend (Vercel function). Separate prefunded demo
// sandbox: its own router, attestation, treasurer and EVM vault, testnet
// only, small amounts. Secrets come from hosting env, never the repo:
// DEMO_STELLAR_SECRET, DEMO_TREASURER_SK, DEMO_EVM_KEY, DEMO_ROUTER,
// DEMO_ATTESTATION_ID, DEMO_VAULT, plus for 1-click break-it:
// DEMO_ATTESTOR1_SK, DEMO_ATTESTOR2_SK (ML-DSA-65 secret hex; public keys
// are derived), DEMO_TEST_ROUTER, DEMO_TEST_ATTESTATION_ID (demo-owned
// depeg sandbox router wired to the labeled 0.95 test peg reader),
// DEMO_ATTEST_FOOTPRINT, DEMO_ROUTE_FOOTPRINT (JSON {data,fee} Soroban
// footprints captured at setup from succeeding simulations; error
// simulations carry no transactionData on this RPC, and without a
// footprint the failing tx cannot be submitted for an explorer link).
// POST {action:"refused"} simulate over-cap route (no funds move)
// POST {action:"route"}   real 0.2 USDC route, rate-limited
// POST {action:"status", burnTx, routeId} iris + mint, then credit+supply
// POST {action:"break-replay"|"break-depeg"|"break-undercollat"}
//   submit a REAL failing testnet tx so the block is recorded on-chain
//   with an explorer link; rate-limited per action. If simulation
//   unexpectedly succeeds nothing is submitted and blocked:false returns.
import * as StellarSdk from "@stellar/stellar-sdk";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ethers } from "ethers";
import { createHash } from "crypto";

const RPC = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const server = new StellarSdk.rpc.Server(RPC);
const AMOUNT = 2_000_000; // 0.2 USDC at 7 decimals; CCTP fee capped 0.06
const BN254_FIELD_PRIME =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

// Vault commitments are BN254 field elements. A raw SHA-256 digest is
// usually >= the field prime and creditRoute reverts with
// CommitmentNotFieldElement (0x1e5fac28), so reduce deterministically
// into [1, prime).
export function demoCommitment(routeId) {
  const digest = createHash("sha256").update("demo:" + routeId).digest("hex");
  const value = (BigInt("0x" + digest) % (BN254_FIELD_PRIME - 1n)) + 1n;
  return "0x" + value.toString(16).padStart(64, "0");
}
const hits = new Map(); // ip -> [timestamps], best-effort per instance
let lastRouteAt = 0;

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  if (list.length >= 3 || now - lastRouteAt < 60_000) return true;
  list.push(now); hits.set(ip, list); lastRouteAt = now;
  return false;
}

// Break-it gets its own limiter so it never blocks (or is blocked by) the
// real route: 3/hour/ip per action plus a 20s global gap per action. The
// frontend runs the three actions sequentially, so per-action gaps do not
// collide with each other.
const breakHits = new Map(); // `${action}:${ip}` -> [timestamps]
const breakLastAt = new Map(); // action -> timestamp
function breakRateLimited(action, ip) {
  const now = Date.now();
  const key = `${action}:${ip}`;
  const list = (breakHits.get(key) || []).filter((t) => now - t < 3600_000);
  if (list.length >= 3 || now - (breakLastAt.get(action) || 0) < 20_000) return true;
  list.push(now); breakHits.set(key, list); breakLastAt.set(action, now);
  return false;
}
const scBytes = (b) => StellarSdk.xdr.ScVal.scvBytes(b);
const scVec = (items) => StellarSdk.xdr.ScVal.scvVec(items);
const scU32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });
const scU64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const scI128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
function scStruct(fields) {
  return StellarSdk.xdr.ScVal.scvMap(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => new StellarSdk.xdr.ScMapEntry({ key: StellarSdk.xdr.ScVal.scvSymbol(k), val: v })));
}
const i128 = (v) => { const b = Buffer.alloc(16); b.writeBigInt64BE(BigInt(v) >> 64n, 0); b.writeBigUInt64BE(BigInt(v) & ((1n << 64n) - 1n), 8); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(v)); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
// V2 signatures bind network_id (SHA-256 of passphrase) and router.
const bound = (domain, router) => Buffer.concat([
  Buffer.from(domain), createHash("sha256").update(PASSPHRASE).digest(), Buffer.from(router)]);

function routeArgs(amount, nonce, attestationIdHex = process.env.DEMO_ATTESTATION_ID, router = process.env.DEMO_ROUTER) {
  const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(process.env.DEMO_VAULT.slice(2), "hex")]);
  const attestationId = Buffer.from(attestationIdHex, "hex");
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const msg = Buffer.concat([bound("SCRUB:ROUTE:V2", router), i128(amount), u32(6), vault32,
    u64(nonce), u64(expiry), attestationId, u32(0)]);
  const sig = ml_dsa65.sign(msg, Buffer.from(process.env.DEMO_TREASURER_SK, "hex"));
  return [scBytes(attestationId),
    scStruct({ amount: scI128(amount), dest_domain: scU32(6), vault: scBytes(vault32),
      nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(0) }),
    scBytes(Buffer.from(sig))];
}
async function buildTx(kp, fn, args, contractId = process.env.DEMO_ROUTER) {
  const account = await server.getAccount(kp.publicKey());
  const contract = new StellarSdk.Contract(contractId);
  return new StellarSdk.TransactionBuilder(account, { fee: "10000000", networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(fn, ...args)).setTimeout(120).build();
}
async function simulate(kp, fn, args, contractId) {
  const sim = await server.simulateTransaction(await buildTx(kp, fn, args, contractId));
  if (StellarSdk.rpc.Api.isSimulationError(sim)) return { error: sim.error };
  return { value: sim.result?.retval ? StellarSdk.scValToNative(sim.result.retval) : null };
}

// ---- 1-click break-it ----
// ScrubError codes (contracts/common) for the gates these actions hit,
// plus neighbours so an unexpected earlier gate is named honestly instead
// of being mislabeled as the expected one.
const ERROR_NAMES = {
  1: "AttestorInactive", 2: "BadProof", 3: "CommitmentMismatch",
  4: "QuorumFailed", 5: "StaleOracle", 6: "NonceUsed", 7: "Expired",
  8: "PolicyLimit", 9: "Paused", 10: "AttestationNotFound",
  11: "AttestationExpired", 18: "InvalidPublicSignals", 19: "PegBroken",
  20: "ThresholdNotMet", 21: "DuplicateSigner",
  24: "EpochReplay", 25: "ReserveRatioTooLow",
  32: "AttestationCapExceeded", 33: "AttestationRevoked",
};
function errorLabel(simError, expected) {
  const m = /Error\(Contract, #(\d+)\)/.exec(simError || "");
  if (!m) return expected;
  const code = Number(m[1]);
  return ERROR_NAMES[code] ? `${ERROR_NAMES[code]} #${code}` : `ContractError #${code}`;
}

// submit_attestation args signed by the 2 demo attestors. The router
// checks signatures, then epoch, then the reserve-ratio floor, and only
// then public signals / ZK proof, so a dummy commitment/proof/signals
// still reaches the EpochReplay and ReserveRatioTooLow gates by name.
function attestArgs(epoch, ratioBps, router = process.env.DEMO_ROUTER) {
  const valuation = 100_000_000_000n; // any value; blocked before quorum/proof
  const commitment = createHash("sha256").update("demo-break-it").digest();
  const signers = [process.env.DEMO_ATTESTOR1_SK, process.env.DEMO_ATTESTOR2_SK]
    .map((hex, i) => {
      const sk = Buffer.from(hex, "hex");
      const id = i + 1;
      const msg = Buffer.concat([bound("SCRUB:REPORT:V2", router), u64(epoch),
        i128(valuation), commitment, u32(id), u32(ratioBps), i128(100_000_000)]);
      return scStruct({ attestor_id: scU32(id),
        public_key: scBytes(Buffer.from(ml_dsa65.getPublicKey(sk))),
        signature: scBytes(Buffer.from(ml_dsa65.sign(msg, sk))) });
    });
  const zero32 = Buffer.alloc(32);
  return [scVec(signers),
    scStruct({ epoch: scU64(epoch), valuation_price: scI128(valuation),
      commitment: scBytes(commitment), min_ratio_bps: scU32(ratioBps), max_total_amount: scI128(100_000_000) }),
    scStruct({ a: scBytes(Buffer.alloc(64)), b: scBytes(Buffer.alloc(128)),
      c: scBytes(Buffer.alloc(64)) }),
    scVec([scBytes(zero32), scBytes(zero32), scBytes(zero32), scBytes(zero32)])];
}

// Submit a transaction expected to fail on-chain so the failure itself is
// recorded with a tx hash (same pattern as scripts/lib.mjs
// invokeExpectFail): simulate, build manually with the simulation
// footprint/minResourceFee (assembleTransaction rejects error sims),
// sign, send, poll. If simulation unexpectedly succeeds, submit nothing.
async function invokeExpectFail(kp, contractId, fn, args, footprintEnv) {
  const sim = await server.simulateTransaction(await buildTx(kp, fn, args, contractId));
  if (!StellarSdk.rpc.Api.isSimulationError(sim)) return { blocked: false, simError: null };
  const simError = sim.error;
  let sorobanData = sim.transactionData?.build();
  let minFee = Number(sim.minResourceFee ?? 0);
  if (!sorobanData && footprintEnv && process.env[footprintEnv]) {
    const fp = JSON.parse(process.env[footprintEnv]);
    sorobanData = StellarSdk.xdr.SorobanTransactionData.fromXDR(fp.data, "base64");
    minFee = Number(fp.fee ?? 0);
  }
  if (!sorobanData) {
    return { blocked: true, simError, txHash: null, status: "NO_FOOTPRINT" };
  }
  const account = await server.getAccount(kp.publicKey());
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: String(1_000_000 + minFee),
    networkPassphrase: PASSPHRASE,
    sorobanData,
  }).addOperation(contract.call(fn, ...args)).setTimeout(120).build();
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    return { blocked: true, simError, txHash: sent.hash ?? null, status: "SEND_ERROR" };
  }
  let result = await server.getTransaction(sent.hash);
  for (let i = 0; result.status === "NOT_FOUND" && i < 25; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    result = await server.getTransaction(sent.hash);
  }
  return { blocked: result.status !== "SUCCESS", simError,
    txHash: sent.hash, status: result.status };
}

async function breakIt(kp, action) {
  let router, fn, args, expected;
  if (action === "break-replay") {
    // Epoch 1 is the demo sandbox's accepted attestation epoch.
    router = process.env.DEMO_ROUTER; fn = "submit_attestation";
    args = attestArgs(1, 15000); expected = "EpochReplay #24";
  } else if (action === "break-undercollat") {
    // Fresh large epoch (never consumed: blocked at the ratio floor),
    // ratio 9999 bps = 99.99% < the 10000 bps on-chain floor.
    router = process.env.DEMO_ROUTER; fn = "submit_attestation";
    args = attestArgs(Math.floor(Date.now() / 1000), 9999);
    expected = "ReserveRatioTooLow #25";
  } else { // break-depeg
    // Demo-owned test router whose quorum reads the labeled 0.95 test
    // peg reader (not a live oracle). Treasurer signature is valid, so
    // the route reaches the peg gate.
    router = process.env.DEMO_TEST_ROUTER; fn = "route";
    let nonce = Math.floor(Date.now() / 1000);
    while ((await simulate(kp, "nonce_used", [scU64(nonce)], router)).value) nonce++;
    args = routeArgs(AMOUNT, nonce, process.env.DEMO_TEST_ATTESTATION_ID, router);
    expected = "PegBroken #19";
  }
  const r = await invokeExpectFail(kp, router, fn, args,
    action === "break-depeg" ? "DEMO_ROUTE_FOOTPRINT" : "DEMO_ATTEST_FOOTPRINT");
  return { blocked: r.blocked, case: action,
    error: r.blocked ? errorLabel(r.simError, expected) : null,
    detail: (r.simError || "simulation succeeded; nothing submitted").slice(0, 300),
    txHash: r.txHash ?? null,
    explorerUrl: r.txHash
      ? `https://stellar.expert/explorer/testnet/tx/${r.txHash}` : null,
    status: r.status ?? null, router };
}
async function invoke(kp, fn, args) {
  let tx = await buildTx(kp, fn, args);
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  tx = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(JSON.stringify(sent.errorResult));
  let result = await server.getTransaction(sent.hash);
  while (result.status === "NOT_FOUND") {
    await new Promise((r) => setTimeout(r, 2000));
    result = await server.getTransaction(sent.hash);
  }
  if (result.status !== "SUCCESS") throw new Error(`tx ${sent.hash} ${result.status}`);
  return { hash: sent.hash, value: result.returnValue ? StellarSdk.scValToNative(result.returnValue) : null };
}

// The burn transaction return value IS the routeId the router computed.
// Credit only when the supplied pair matches on-chain: a mismatched or
// invented routeId must never be credited against someone else's burn.
export function burnMatchesRoute(txResult, routeId) {
  if (!txResult || txResult.status !== "SUCCESS" || !txResult.returnValue) return false;
  const value = StellarSdk.scValToNative(txResult.returnValue);
  return Buffer.from(value).toString("hex") === String(routeId).toLowerCase();
}
async function status(burnTx, routeId) {
  const out = { iris: "pending", mintTx: null, creditTx: null, supplyTx: null };
  if (!/^[0-9a-fA-F]{64}$/.test(burnTx) || !/^[0-9a-fA-F]{64}$/.test(routeId)) {
    return { ...out, error: "burnTx and routeId must be 64-char hex", complete: false };
  }
  const burn = await server.getTransaction(burnTx);
  if (!burnMatchesRoute(burn, routeId)) {
    return { ...out, error: "burnTx does not match routeId on-chain; nothing credited",
      burnStatus: burn?.status ?? null, complete: false };
  }
  out.burnVerified = true;
  try {
    const iris = await (await fetch(
      `https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${burnTx}`)).json();
    out.iris = iris.messages?.[0]?.status ?? "pending";
    out.mintTx = iris.messages?.[0]?.forwardTxHash ?? null;
  } catch { /* pending */ }
  const provider = new ethers.JsonRpcProvider("https://sepolia.base.org");
  const wallet = new ethers.Wallet(process.env.DEMO_EVM_KEY, provider);
  const vault = new ethers.Contract(process.env.DEMO_VAULT, [
    "function liquidBalance() view returns (uint256)",
    "function creditedRoutes(bytes32) view returns (bool)",
    "function creditRoute(bytes32,uint256,bytes32) returns (uint256)",
    "function supplyToAave(uint256)",
    "function accountedAssets() view returns (uint256)",
    "function aavePrincipal() view returns (uint256)",
  ], wallet);
  const route32 = "0x" + routeId;
  const liquid = await vault.liquidBalance();
  out.liquidUsdc6dec = liquid.toString();
  // 0.2 USDC burned, 0.06 CCTP forwarding fee, 0.14 minted. Credit and
  // supply exactly that, never sweep unrelated liquid left in the vault.
  const minted = 140_000n;
  if (out.iris !== "complete" || liquid < minted) return out;
  // Mint landed in the demo vault (Circle forwarding). Credit then supply.
  if (!(await vault.creditedRoutes(route32))) {
    const commitment = demoCommitment(routeId);
    const tx = await vault.creditRoute(route32, minted, commitment);
    out.creditTx = tx.hash;
    await tx.wait();
  } else if ((await vault.aavePrincipal()) >= (await vault.accountedAssets())) {
    // Already credited and supplied; any liquid is not this route's.
    out.complete = true;
    out.mintedUsdc6dec = minted.toString();
    return out;
  }
  const tx2 = await vault.supplyToAave(minted);
  out.supplyTx = tx2.hash;
  await tx2.wait();
  out.complete = true;
  out.mintedUsdc6dec = minted.toString();
  return out;
}

const BREAK_ACTIONS = {
  "break-replay": ["DEMO_ATTESTOR1_SK", "DEMO_ATTESTOR2_SK"],
  "break-undercollat": ["DEMO_ATTESTOR1_SK", "DEMO_ATTESTOR2_SK"],
  "break-depeg": ["DEMO_TEST_ROUTER", "DEMO_TEST_ATTESTATION_ID"],
};

export default async function handler(req, res) {
  // CORS: the dashboard is also served from GitHub Pages, which calls
  // this function cross-origin on the Vercel mirror.
  res.setHeader?.("Access-Control-Allow-Origin", "*");
  res.setHeader?.("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader?.("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!process.env.DEMO_ROUTER) return res.status(503).json({ error: "demo backend not configured" });
  const { action, burnTx, routeId } = req.body || {};
  try {
    const kp = StellarSdk.Keypair.fromSecret(process.env.DEMO_STELLAR_SECRET);
    if (action === "refused") {
      const sim = await simulate(kp, "route", routeArgs(2_000_000_000, 987654321));
      return res.json({ refused: Boolean(sim.error), detail: sim.error || "not refused",
        router: process.env.DEMO_ROUTER });
    }
    if (action === "route") {
      const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0];
      if (rateLimited(ip)) return res.status(429).json({ error: "rate limited, try again in a minute" });
      let nonce = Math.floor(Date.now() / 1000);
      while ((await simulate(kp, "nonce_used", [scU64(nonce)])).value) nonce++;
      const r = await invoke(kp, "route", routeArgs(AMOUNT, nonce));
      return res.json({ burnTx: r.hash, routeId: Buffer.from(r.value).toString("hex"),
        router: process.env.DEMO_ROUTER, amountUsdc: "0.2" });
    }
    if (action === "status" && burnTx && routeId) return res.json(await status(burnTx, routeId));
    if (BREAK_ACTIONS[action]) {
      const missing = BREAK_ACTIONS[action].filter((n) => !process.env[n]);
      if (missing.length) {
        return res.status(503).json({
          error: `break-it not configured: missing ${missing.join(", ")}` });
      }
      const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0];
      if (breakRateLimited(action, ip)) {
        return res.status(429).json({ error: "rate limited, try again in a minute" });
      }
      return res.json(await breakIt(kp, action));
    }
    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e).slice(0, 300) });
  }
}
