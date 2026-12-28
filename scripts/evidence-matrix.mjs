// Evidence matrix: every fail case submitted as a real testnet tx so the
// block itself has a hash. Pass cases are recorded from deployments.json
// by the runner. Results land in deployments.evidenceMatrix.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, getDeployer, invoke, invokeExpectFail, simulate, simulateRaw,
  scBytes, scU32, scU64, scI128, scBool, scStruct, scVec, proofToScVal, signersScVal, invokeAdmin } from "./lib.mjs";
import { reportMessage, routeMessage, REPORT_BASE, DEFAULT_MAX_TOTAL_AMOUNT } from "./messages.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const C = deployments.contracts;
const deployer = await getDeployer();
const src = deployer.publicKey();
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(deployments.evmVaultV2.slice(2), "hex")]);
const attestorKeys = { 1: "attestor", 2: "attestor2", 3: "attestor3" };
const attestorKey = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys", `${attestorKeys[id] ?? "attestor3"}.json`), "utf8"));
const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const rows = deployments.evidenceMatrix?.rows ?? [];
const save = () => {
  deployments.evidenceMatrix = { updated: new Date().toISOString().slice(0, 10), rows, total: rows.length, pass: rows.filter((r) => r.result === "PASS").length, blocked: rows.filter((r) => r.result === "BLOCKED").length };
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
};
function row(name, result, hash, detail) {
  const r = { name, result, hash: hash ?? null, detail: String(detail).slice(0, 300) };
  const i = rows.findIndex((x) => x.name === name);
  if (i >= 0) rows[i] = r; else rows.push(r);
  console.log(`${result}  ${name}  ${hash ?? ""}  ${r.detail.slice(0, 120)}`);
  save();
  return r;
}
const REPORT = { ...REPORT_BASE, max_total_amount: DEFAULT_MAX_TOTAL_AMOUNT };
async function nextEpoch() {
  const r = await simulate(C.router, "last_epoch", [], src);
  if (r.error) throw new Error("last_epoch read failed: " + r.error);
  return Number(r.value) + 1;
}
function routeArgs({ amount = 10_000_000, nonce = 900, expiry = Math.floor(Date.now() / 1000) + 1800, rail = 0, flipSig = false, attestationId = deployments.attestationId, destDomain = 6, vault = vault32 }) {
  const idBuf = Buffer.from(attestationId, "hex");
  const msg = routeMessage(C.router, amount, destDomain, vault, nonce, expiry, idBuf, rail);
  const sig = Buffer.from(ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex")));
  if (flipSig) sig[100] ^= 1;
  const req = scStruct({
    amount: scI128(amount), dest_domain: scU32(destDomain), vault: scBytes(vault),
    nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(rail),
  });
  return [scBytes(idBuf), req, scBytes(sig)];
}
const proofCache = new Map();
async function attestArgs({ epoch, valuation = 457_000_000_000n, ratio = 15000, wrongCommitment = false, flipSig = false, signerIds = [1, 2], signerRouter = C.router } = {}) {
  epoch ??= await nextEpoch();
  const commitmentDec = await computeReservesCommitment({ ...REPORT, epoch: String(epoch) });
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const cacheKey = `${epoch}:${ratio}`;
  if (!proofCache.has(cacheKey)) {
    proofCache.set(cacheKey, await generateReservesProof({ ...REPORT, epoch: String(epoch), min_ratio_bps: String(ratio) }));
  }
  const { proof, publicSignals } = proofCache.get(cacheKey);
  const used = wrongCommitment ? Buffer.from(commitmentBuf) : commitmentBuf;
  if (wrongCommitment) used[0] ^= 1;
  const signers = signerIds.map((id) => {
    const key = attestorKey(id);
    const msg = reportMessage(signerRouter, epoch, valuation, used, id, ratio, DEFAULT_MAX_TOTAL_AMOUNT);
    const signature = Buffer.from(ml_dsa65.sign(msg, Buffer.from(key.secretKey, "hex")));
    if (flipSig && id === signerIds[0]) signature[100] ^= 1;
    return { id, publicKeyHex: key.publicKey, signature };
  });
  const report = scStruct({
    epoch: scU64(epoch), valuation_price: scI128(valuation),
    commitment: scBytes(used), min_ratio_bps: scU32(ratio), max_total_amount: scI128(DEFAULT_MAX_TOTAL_AMOUNT),
  });
  const signals = scVec(publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex"))));
  return [signersScVal(signers), report, proofToScVal(proof), signals];
}
let routeFootprint = null;
let attestFootprint = null;
async function failRow(name, gate, contractId, fn, args) {
  if (fn === "route" && !routeFootprint) {
    
routeFootprint = await simulateRaw(deployer, C.router, "route", routeArgs({ nonce: 950 }));
    if (!routeFootprint.transactionData) console.log("route footprint sim error:", routeFootprint.error);
  }
  if (fn === "submit_attestation" && !attestFootprint) {
    attestFootprint = await simulateRaw(deployer, C.router, "submit_attestation", await attestArgs({}));
  }
  const r = await invokeExpectFail(deployer, contractId, fn, args, name, fn === "route" ? routeFootprint : attestFootprint);
  const blocked = r.status === "FAILED" || r.status === "SEND_ERROR";
  return row(name, blocked ? "BLOCKED" : "NOT BLOCKED", r.hash, `${gate}; status=${r.status}; ${r.simError ?? ""}`);
}

// Refresh a live attestation at the next epoch first (headline TTL is 1h,
// and its epoch can never be reused). Keep the exact args: the epoch
// replay row resubmits them unchanged.
let refreshArgs = null;
{
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
  const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
  const valuation = BigInt(read.value.price) / 10_000_000n;
  const args = await attestArgs({ valuation });
  refreshArgs = args;
  const r = await invoke(deployer, C.router, "submit_attestation", args, "matrix setup: fresh attestation");
  deployments.attestationId = Buffer.from(r.value).toString("hex");
  save();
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
routeFootprint = await simulateRaw(deployer, C.router, "route", routeArgs({ nonce: 950 }));
if (!routeFootprint.transactionData) throw new Error("route footprint sim failed: " + routeFootprint.error);
console.log("route footprint ok");
// 1. Reserves below liabilities: no proof can exist, no tx possible.
try {
  await generateReservesProof({ ...REPORT, liabilities: "3000000000", epoch: "1", min_ratio_bps: "15000" });
  row("reserves below liabilities", "NOT BLOCKED", null, "proof generated (BAD)");
} catch (e) {
  row("reserves below liabilities", "BLOCKED", null, `ZK circuit assertion at proving time, no tx can exist: ${e.message.split("\n")[0]}`);
}
// 2. Proof bound to wrong report.
await failRow("proof bound to a different report", "CommitmentMismatch #3", C.router, "submit_attestation", await attestArgs({ wrongCommitment: true }));
// 3. Flipped attestor signature.
await failRow("flipped attestor signature", "ML-DSA-65 host trap CAP-87", C.router, "submit_attestation", await attestArgs({ flipSig: true }));
// 5. Stale oracle.
await waitReflectorAge(75);
await invokeAdmin(C.quorum, "set_limits", [scU64(60), scU32(50)], "matrix staleness 60s");
try {
  await failRow("stale oracle readings", "StaleOracle #5", C.router, "route", routeArgs({ nonce: 902 }));
} finally {
  await invokeAdmin(C.quorum, "set_limits", [scU64(10800), scU32(50)], "matrix restore staleness");
}
// 6. Peg broken: tighten peg band to 1bp, route blocked, restore.
await invokeAdmin(C.quorum, "set_peg_limits", [scU32(1), scU64(43200)], "matrix peg band 1bp");
try {
  await failRow("USDC peg broken", "PegBroken #19", C.router, "route", routeArgs({ nonce: 903 }));
} finally {
  const r = await invokeAdmin(C.quorum, "set_peg_limits", [scU32(100), scU64(43200)], "matrix restore peg band");
  row("peg band restored", "PASS", r.hash, "peg_band_bps back to 100");
}
// 7-12. Route gate failures.
await failRow("flipped treasurer signature", "ML-DSA-65 host trap CAP-87", C.router, "route", routeArgs({ nonce: 904, flipSig: true }));
await failRow("replayed route nonce", "NonceUsed #6", C.router, "route", routeArgs({ nonce: (deployments.nextNonce || 2) - 1 }));
await failRow("expired route authorization", "Expired #7", C.router, "route", routeArgs({ nonce: 905, expiry: Math.floor(Date.now() / 1000) - 60 }));
await failRow("amount over policy cap", "PolicyLimit #8", C.router, "route", routeArgs({ nonce: 906, amount: 1_010_000_000 }));
await failRow("destination not allowlisted", "DestinationNotAllowed #13", C.router, "route", routeArgs({ nonce: 907, destDomain: 99 }));
const badVault = Buffer.concat([Buffer.alloc(12), Buffer.from("000000000000000000000000000000000000dEaD", "hex")]);
await failRow("vault not allowlisted", "VaultNotAllowed #14", C.router, "route", routeArgs({ nonce: 908, vault: badVault }));
// 13. Paused.
await invokeAdmin(C.router, "pause", [], "matrix pause");
try {
  await failRow("route while paused", "Paused #9", C.router, "route", routeArgs({ nonce: 909 }));
} finally {
  await invokeAdmin(C.router, "unpause", [], "matrix unpause");
}
// 4. Quorum disagreement: attest bad valuation (pass), route blocked.
{
  const oldId = deployments.attestationId;
  const r = await invoke(deployer, C.router, "submit_attestation", await attestArgs({ valuation: 300_000_000_000n }), "matrix setup attest bad valuation (next epoch)");
  const badId = Buffer.from(r.value).toString("hex");
  row("attest bad valuation (setup)", "PASS", r.hash, "attestation stored; route must fail quorum");
  await failRow("valuation no oracle agrees with", "QuorumFailed #4", C.router, "route", routeArgs({ attestationId: badId, nonce: 901 }));
  await failRow("route on revoked old epoch", "AttestationRevoked #33 (new epoch revokes old)", C.router, "route", routeArgs({ attestationId: oldId, nonce: 915 }));
  // Refresh a good attestation so later route rows reach their own gate.
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
  const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
  const valuation = BigInt(read.value.price) / 10_000_000n;
  const rr = await invoke(deployer, C.router, "submit_attestation", await attestArgs({ valuation }), "matrix setup: refresh good attestation");
  deployments.attestationId = Buffer.from(rr.value).toString("hex");
  save();
}
await failRow("non-production rail", "RailNotAllowed #22", C.router, "route", routeArgs({ nonce: 914, rail: 1 }));
await failRow("only one attestor signature", "ThresholdNotMet #20 (2-of-3)", C.router, "submit_attestation", await attestArgs({ signerIds: [1] }));
await failRow("duplicate attestor signer", "DuplicateSigner #21", C.router, "submit_attestation", await attestArgs({ signerIds: [1, 1] }));
await failRow("unregistered attestor signer", "AttestorInactive #1", C.router, "submit_attestation", await attestArgs({ signerIds: [1, 99] }));
// Epoch replay: resubmit the exact attestation that succeeded in setup.
await failRow("replayed attestation epoch", "EpochReplay #24", C.router, "submit_attestation", refreshArgs);
// Reserve ratio below the on-chain floor: fresh epoch, valid signatures
// and a valid proof for a 9999 bps floor, still blocked.
await failRow("reserve ratio below floor", "ReserveRatioTooLow #25", C.router, "submit_attestation", await attestArgs({ ratio: 9999 }));
await failRow("amount over attestation total cap", "AttestationCapExceeded #32 (proved 10 USDC total cap)", C.router, "route", routeArgs({ nonce: 916, amount: 100_000_010 }));
await failRow("report signature for other router", "ML-DSA-65 host trap CAP-87 (network/router-bound)", C.router, "submit_attestation", await attestArgs({ signerRouter: C.quorum }));
save();
const bad = rows.filter((r) => r.result === "NOT BLOCKED");
console.log(`matrix stellar rows: ${rows.length}, not blocked: ${bad.length}`);
if (bad.length) process.exit(1);

process.exit(0); // snarkjs workers would keep the process alive
