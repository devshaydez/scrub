// Evidence matrix: every fail case submitted as a real testnet tx so the
// block itself has a hash. Pass cases are recorded from deployments.json
// by the runner. Results land in deployments.evidenceMatrix.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, getDeployer, invoke, invokeExpectFail, simulate, simulateRaw,
  scBytes, scU32, scU64, scI128, scBool, scStruct, scVec, proofToScVal, signersScVal,
} from "./lib.mjs";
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
  deployments.evidenceMatrix = { updated: "2026-12-19", rows };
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
  return Buffer.concat([Buffer.from("ROUTER:REPORT:V1"), e, v, commitmentBuf, a]);
}
function routeMessage(amount, destDomain, vaultBuf, nonce, expiry, attestationIdBuf) {
  const amt = Buffer.alloc(16);
  amt.writeBigInt64BE(BigInt(amount) >> 64n, 0);
  amt.writeBigUInt64BE(BigInt(amount) & ((1n << 64n) - 1n), 8);
  const d = Buffer.alloc(4); d.writeUInt32BE(destDomain);
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(nonce));
  const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(expiry));
  return Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), amt, d, vaultBuf, n, x, attestationIdBuf]);
}
function routeArgs({ amount = 10_000_000, nonce = 900, expiry = Math.floor(Date.now() / 1000) + 1800, rail = 1, flipSig = false, attestationId = deployments.attestationId, destDomain = 6, vault = vault32 }) {
  const idBuf = Buffer.from(attestationId, "hex");
  const msg = routeMessage(amount, destDomain, vault, nonce, expiry, idBuf);
  const sig = Buffer.from(ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex")));
  if (flipSig) sig[100] ^= 1;
  const req = scStruct({
    amount: scI128(amount), dest_domain: scU32(destDomain), vault: scBytes(vault),
    nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(rail),
  });
  return [scBytes(idBuf), req, scBytes(sig)];
}
let proofCache = null;
async function attestArgs({ valuation = 457_000_000_000n, wrongCommitment = false, flipSig = false, signerIds = [1, 2] }) {
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  proofCache ??= await generateReservesProof(REPORT);
  const { proof, publicSignals } = proofCache;
  const used = wrongCommitment ? Buffer.from(commitmentBuf) : commitmentBuf;
  if (wrongCommitment) used[0] ^= 1;
  const signers = signerIds.map((id) => {
    const key = attestorKey(id);
    const msg = reportMessage(7, valuation, used, id);
    const signature = Buffer.from(ml_dsa65.sign(msg, Buffer.from(key.secretKey, "hex")));
    if (flipSig && id === signerIds[0]) signature[100] ^= 1;
    return { id, publicKeyHex: key.publicKey, signature };
  });
  const report = scStruct({
    epoch: scU64(7), valuation_price: scI128(valuation),
    commitment: scBytes(used), min_ratio_bps: scU32(15000),
  });
  const signals = scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex"))));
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

routeFootprint = await simulateRaw(deployer, C.router, "route", routeArgs({ nonce: 950 }));
if (!routeFootprint.transactionData) throw new Error("route footprint sim failed: " + routeFootprint.error);
console.log("route footprint ok");
// 1. Reserves below liabilities: no proof can exist, no tx possible.
try {
  await generateReservesProof({ ...REPORT, liabilities: "2000000" });
  row("reserves below liabilities", "NOT BLOCKED", null, "proof generated (BAD)");
} catch (e) {
  row("reserves below liabilities", "BLOCKED", null, `ZK circuit assertion at proving time, no tx can exist: ${e.message.split("\n")[0]}`);
}
// 2. Proof bound to wrong report.
await failRow("proof bound to a different report", "CommitmentMismatch #3", C.router, "submit_attestation", await attestArgs({ wrongCommitment: true }));
// 3. Flipped attestor signature.
await failRow("flipped attestor signature", "ML-DSA-65 host trap CAP-87", C.router, "submit_attestation", await attestArgs({ flipSig: true }));
// 5. Stale oracle.
await invoke(deployer, C.quorum, "set_limits", [scU64(1), scU32(50)], "matrix staleness 1s");
try {
  await failRow("stale oracle readings", "StaleOracle #5", C.router, "route", routeArgs({ nonce: 902 }));
} finally {
  await invoke(deployer, C.quorum, "set_limits", [scU64(10800), scU32(50)], "matrix restore staleness");
}
// 6. Peg broken: tighten peg band to 0 bps, route blocked, restore.
await invoke(deployer, C.quorum, "set_peg_limits", [scU32(0), scU64(43200)], "matrix peg band 0");
try {
  await failRow("USDC peg broken", "PegBroken #19", C.router, "route", routeArgs({ nonce: 903 }));
} finally {
  const r = await invoke(deployer, C.quorum, "set_peg_limits", [scU32(100), scU64(43200)], "matrix restore peg band");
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
await invoke(deployer, C.router, "pause", [], "matrix pause");
try {
  await failRow("route while paused", "Paused #9", C.router, "route", routeArgs({ nonce: 909 }));
} finally {
  await invoke(deployer, C.router, "unpause", [], "matrix unpause");
}
// 4. Quorum disagreement: attest bad valuation (pass), route blocked.
{
  const r = await invoke(deployer, C.router, "submit_attestation", await attestArgs({ valuation: 300_000_000_000n }), "matrix setup attest bad valuation");
  const badId = Buffer.from(r.value).toString("hex");
  row("attest bad valuation (setup)", "PASS", r.hash, "attestation stored; route must fail quorum");
  await failRow("valuation no oracle agrees with", "QuorumFailed #4", C.router, "route", routeArgs({ attestationId: badId, nonce: 901 }));
}
await failRow("only one attestor signature", "ThresholdNotMet #20 (2-of-3)", C.router, "submit_attestation", await attestArgs({ signerIds: [1] }));
await failRow("duplicate attestor signer", "DuplicateSigner #21", C.router, "submit_attestation", await attestArgs({ signerIds: [1, 1] }));
await failRow("unregistered attestor signer", "AttestorInactive #1", C.router, "submit_attestation", await attestArgs({ signerIds: [1, 99] }));
save();
const bad = rows.filter((r) => r.result === "NOT BLOCKED");
console.log(`matrix stellar rows: ${rows.length}, not blocked: ${bad.length}`);
if (bad.length) process.exit(1);
