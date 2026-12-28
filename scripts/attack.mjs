// Scrub attack lab: each bad route must be blocked by a named gate.
// Runs against live Stellar testnet deployments in deployments.json.
// Most scenarios are simulations (no state change); pause/staleness
// scenarios toggle our own admin config and restore it immediately.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, getDeployer, invoke, simulate,
  scBytes, scU32, scU64, scI128, scBool, scStruct, scVec, proofToScVal, signersScVal, invokeAdmin } from "./lib.mjs";
import { reportMessage, routeMessage, REPORT_BASE, DEFAULT_MAX_TOTAL_AMOUNT } from "./messages.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const C = deployments.contracts;
const deployer = await getDeployer();
const src = deployer.publicKey();
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from((deployments.evmVaultV2 || deployments.evmVault).slice(2), "hex")]);
const attestor = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/attestor.json"), "utf8"));
const attestor2 = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/attestor2.json"), "utf8"));
function twoSigners(epoch, valuation, commitmentBuf, ratio = 15000, signerRouter = C.router) {
  return signersScVal([1, 2].map((id) => {
    const key = id === 1 ? attestor : attestor2;
    return { id, publicKeyHex: key.publicKey, signature: ml_dsa65.sign(reportMessage(signerRouter, epoch, valuation, commitmentBuf, id, ratio, DEFAULT_MAX_TOTAL_AMOUNT), Buffer.from(key.secretKey, "hex")) };
  }));
}
async function nextEpoch() {
  const r = await simulate(C.router, "last_epoch", [], src);
  if (r.error) throw new Error("last_epoch read failed: " + r.error);
  return Number(r.value) + 1;
}
const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const results = [];
const proofCache = new Map();
async function cachedProof(epoch, ratio = 15000) {
  const key = `${epoch}:${ratio}`;
  if (!proofCache.has(key)) {
    proofCache.set(key, await generateReservesProof({ ...REPORT, epoch: String(epoch), min_ratio_bps: String(ratio) }));
  }
  return proofCache.get(key);
}
async function commitmentFor(epoch) {
  const dec = await computeReservesCommitment({ ...REPORT, epoch: String(epoch) });
  return Buffer.from(BigInt(dec).toString(16).padStart(64, "0"), "hex");
}
// Build submit_attestation args for a fresh epoch (last_epoch + 1 unless
// given). A successful submit consumes the epoch; a blocked one does not.
async function attestArgs({ epoch, valuation, ratio = 15000, wrongCommitment = false, signerRouter }) {
  epoch ??= await nextEpoch();
  const commitmentBuf = await commitmentFor(epoch);
  const used = wrongCommitment ? Buffer.from(commitmentBuf) : commitmentBuf;
  if (wrongCommitment) used[0] ^= 1;
  const { proof, publicSignals } = await cachedProof(epoch, ratio);
  const report = scStruct({ epoch: scU64(epoch), valuation_price: scI128(valuation), commitment: scBytes(used), min_ratio_bps: scU32(ratio), max_total_amount: scI128(DEFAULT_MAX_TOTAL_AMOUNT) });
  const signals = scVec(publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex"))));
  return { epoch, args: [twoSigners(epoch, valuation, used, ratio, signerRouter), report, proofToScVal(proof), signals] };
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

const REPORT = { ...REPORT_BASE, max_total_amount: DEFAULT_MAX_TOTAL_AMOUNT };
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


// Refresh a live attestation at the next epoch so route scenarios reach
// their own gate (headline attestation may be past its 1h TTL, and its
// epoch can never be reused).
let liveAttestArgs = null;
async function refreshAttestation() {
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
  const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
  const valuation = BigInt(read.value.price) / 10_000_000n;
  const built = await attestArgs({ valuation });
  const r = await invoke(deployer, C.router, "submit_attestation", built.args, `attack setup: fresh attestation epoch ${built.epoch}`);
  liveAttestArgs = built.args;
  deployments.attestationId = Buffer.from(r.value).toString("hex");
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
  console.log("fresh attestation", deployments.attestationId, "epoch", built.epoch, "valuation", valuation.toString());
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
  await generateReservesProof({ ...REPORT, liabilities: "3000000000", epoch: "1", min_ratio_bps: "15000" });
  record("reserves below liabilities", "ZK reserves proof", /unsatisfiable|constraint/i, { value: "proof generated (BAD)" });
} catch (e) {
  record("reserves below liabilities", "ZK reserves proof", /Assert Failed[\s\S]*Reserves/, { error: `proof generation failed: ${e.message}` });
}

// 2. Proof for a different report: commitment mismatch.
{
  const built = await attestArgs({ valuation: 457_000_000_000n, wrongCommitment: true });
  const sim = await simulate(C.router, "submit_attestation", built.args, src);
  record("proof bound to a different report", "ZK proof bound to signed report (CommitmentMismatch #3)", /Error\(Contract, #3\)/, sim);
}

// 3. One oracle agrees: attest with a bad valuation, route must fail quorum.
{
  const oldAttestationId = deployments.attestationId;
  const built = await attestArgs({ valuation: 300_000_000_000n }); // BTC/USD 30000, far from market
  const r = await invoke(deployer, C.router, "submit_attestation", built.args, `attack setup: attest bad valuation epoch ${built.epoch}`);
  const badId = Buffer.from(r.value).toString("hex");
  const sim = await simulate(C.router, "route", routeArgs({ attestationId: badId, nonce: 901 }), src);
  record("valuation no oracle agrees with", "oracle quorum (QuorumFailed #4)", /Error\(Contract, #4\)/, sim);
  // The bad-valuation epoch revoked the previous good attestation:
  // routing against it now fails as revoked, inside its TTL and cap.
  const simOld = await simulate(C.router, "route", routeArgs({ attestationId: oldAttestationId, nonce: 915 }), src);
  record("route on revoked old epoch", "new epoch revokes old (AttestationRevoked #33)", /Error\(Contract, #33\)/, simOld);
}

// Restore a good attestation at the next epoch so later route scenarios
// reach their own gate instead of failing quorum first. The attestation
// ID changes with the epoch, so record the new one.
{
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"),
    StellarSdk.xdr.ScVal.scvSymbol("BTC"),
  ]);
  const read = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], src);
  const valuation = BigInt(read.value.price) / 10_000_000n;
  const built = await attestArgs({ valuation });
  const r = await invoke(deployer, C.router, "submit_attestation", built.args, `attack setup: restore good attestation epoch ${built.epoch}`);
  liveAttestArgs = built.args;
  deployments.attestationId = Buffer.from(r.value).toString("hex");
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
  console.log("restored attestation", deployments.attestationId, "epoch", built.epoch);
}

// 4. Stale readings: tighten our own staleness bound to 1s, route, restore.
{
  await waitReflectorAge(75);
  await invokeAdmin(C.quorum, "set_limits", [scU64(60), scU32(50)], "attack setup: staleness 60s");
  try {
    const sim = await simulate(C.router, "route", routeArgs({ nonce: 902 }), src);
    record("stale oracle readings", "oracle quorum staleness (StaleOracle #5)", /Error\(Contract, #5\)/, sim);
  } finally {
    await invokeAdmin(C.quorum, "set_limits", [scU64(10800), scU32(50)], "attack cleanup: restore staleness");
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
  await invokeAdmin(C.router, "pause", [], "attack setup: pause");
  try {
    const sim = await simulate(C.router, "route", routeArgs({ nonce: 906 }), src);
    record("route while paused", "circuit breaker (Paused #9)", /Error\(Contract, #9\)/, sim);
  } finally {
    await invokeAdmin(C.router, "unpause", [], "attack cleanup: unpause");
  }
}

// 10. Peg gate: tighten band to 1bp, route must fail PegBroken, restore.
{
  await invokeAdmin(C.quorum, "set_peg_limits", [scU32(1), scU64(43200)], "attack setup: peg band 1bp");
  try {
    const sim = await simulate(C.router, "route", routeArgs({ nonce: 910 }), src);
    record("USDC peg broken", "peg gate (PegBroken #19)", /Error\(Contract, #19\)/, sim);
  } finally {
    await invokeAdmin(C.quorum, "set_peg_limits", [scU32(100), scU64(43200)], "attack cleanup: restore peg band");
  }
}

// 11. Only one attestor signature (2-of-3 threshold).
{
  const epoch = await nextEpoch();
  const commitmentBuf = await commitmentFor(epoch);
  const { proof, publicSignals } = await cachedProof(epoch);
  const valuation = 457_000_000_000n;
  const report = scStruct({ epoch: scU64(epoch), valuation_price: scI128(valuation), commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000), max_total_amount: scI128(DEFAULT_MAX_TOTAL_AMOUNT) });
  const signals = scVec(publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex"))));
  const one = signersScVal([{ id: 1, publicKeyHex: attestor.publicKey, signature: ml_dsa65.sign(reportMessage(C.router, epoch, valuation, commitmentBuf, 1, 15000, DEFAULT_MAX_TOTAL_AMOUNT), Buffer.from(attestor.secretKey, "hex")) }]);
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
// 14. Replayed attestation epoch: resubmit the exact attestation that
// succeeded above (valid signatures, valid proof). Epochs must strictly
// increase, so it is blocked even though nothing else changed.
{
  const sim = await simulate(C.router, "submit_attestation", liveAttestArgs, src);
  record("replayed attestation epoch", "attestation epoch monotonicity (EpochReplay #24)", /Error\(Contract, #24\)/, sim);
}

// 15. Reserve ratio below the on-chain floor: fresh epoch, valid
// signatures and a valid proof for a 9999 bps floor, still blocked.
{
  const built = await attestArgs({ valuation: 457_000_000_000n, ratio: 9999 });
  const sim = await simulate(C.router, "submit_attestation", built.args, src);
  record("reserve ratio below floor", "reserve ratio floor 10000 bps (ReserveRatioTooLow #25)", /Error\(Contract, #25\)/, sim);
}
// 16. Amount over the attestation proved total cap (10 USDC), inside
// the 100 USDC per-route policy cap.
{
  const sim = await simulate(C.router, "route", routeArgs({ nonce: 916, amount: 100_000_010 }), src);
  record("amount over attestation total cap", "proved attestation cap (AttestationCapExceeded #32)", /Error\(Contract, #32\)/, sim);
}
// 17. Report signed for a different router: signatures bind network+router.
{
  const built = await attestArgs({ valuation: 457_000_000_000n, signerRouter: C.quorum });
  const sim = await simulate(C.router, "submit_attestation", built.args, src);
  record("report signature for other router", "network/router-bound ML-DSA-65 (host trap, CAP-87)", /Error\(Crypto|InvalidSignature|trap/i, sim);
}
deployments.attacks = results;
fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2));
const blocked = results.filter((r) => r.result === "BLOCKED").length;
console.log(`\nattack lab: ${blocked}/${results.length} blocked by a named gate`);
if (blocked !== results.length) process.exit(1);

process.exit(0); // snarkjs workers would keep the process alive
