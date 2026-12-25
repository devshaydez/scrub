// Hosted judge demo backend (Vercel function). Separate prefunded demo
// sandbox: its own router, attestation, treasurer and EVM vault, testnet
// only, small amounts. Secrets come from hosting env, never the repo:
// DEMO_STELLAR_SECRET, DEMO_TREASURER_SK, DEMO_EVM_KEY, DEMO_ROUTER,
// DEMO_ATTESTATION_ID, DEMO_VAULT.
// POST {action:"refused"} simulate over-cap route (no funds move)
// POST {action:"route"}   real 0.2 USDC route, rate-limited
// POST {action:"status", burnTx, routeId} iris + mint, then credit+supply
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
const scBytes = (b) => StellarSdk.xdr.ScVal.scvBytes(b);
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

function routeArgs(amount, nonce) {
  const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(process.env.DEMO_VAULT.slice(2), "hex")]);
  const attestationId = Buffer.from(process.env.DEMO_ATTESTATION_ID, "hex");
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const msg = Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), i128(amount), u32(6), vault32,
    u64(nonce), u64(expiry), attestationId, u32(0)]);
  const sig = ml_dsa65.sign(msg, Buffer.from(process.env.DEMO_TREASURER_SK, "hex"));
  return [scBytes(attestationId),
    scStruct({ amount: scI128(amount), dest_domain: scU32(6), vault: scBytes(vault32),
      nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(0) }),
    scBytes(Buffer.from(sig))];
}
async function buildTx(kp, fn, args) {
  const account = await server.getAccount(kp.publicKey());
  const contract = new StellarSdk.Contract(process.env.DEMO_ROUTER);
  return new StellarSdk.TransactionBuilder(account, { fee: "10000000", networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(fn, ...args)).setTimeout(120).build();
}
async function simulate(kp, fn, args) {
  const sim = await server.simulateTransaction(await buildTx(kp, fn, args));
  if (StellarSdk.rpc.Api.isSimulationError(sim)) return { error: sim.error };
  return { value: sim.result?.retval ? StellarSdk.scValToNative(sim.result.retval) : null };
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

async function status(burnTx, routeId) {
  const out = { iris: "pending", mintTx: null, creditTx: null, supplyTx: null };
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

export default async function handler(req, res) {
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
    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e).slice(0, 300) });
  }
}
