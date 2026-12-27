// Generates ML-DSA-65 test fixtures (public keys + signatures only, no secrets
// committed) for router contract tests. Seeds are fixed test seeds.
// Also embeds real Groth16 reserves proofs (epoch 5 and 6, ratio 10000)
// and the reserves verification key so router tests can run a successful
// attestation end to end, plus signatures for replay / older-epoch /
// below-floor-ratio reports. Run from scripts/ so circuit deps resolve:
//   cd scripts && node gen-router-fixture.mjs
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import fs from "fs";
import { generateReservesProof, computeReservesCommitment, formatG1, formatG2 } from "../circuits/lib/scrub-zk.mjs";
import { reportMessage, routeMessage, recoveryMessage, treasurerPossessionMessage, networkId, REPORT_BASE } from "./messages.mjs";

// Fixed router address the contract tests register at, so V2 signatures
// bind to exactly this network + router.
export const TEST_ROUTER = "CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK";
const CAPS = { 5: "10000000", 6: "20000000" }; // 1 USDC, then 2 USDC total

const commitment = "ab".repeat(32);
const attestor = ml_dsa65.keygen(new Uint8Array(32).fill(11));
const treasurer = ml_dsa65.keygen(new Uint8Array(32).fill(22));
const sign = (epoch, commitmentHex, ratioBps = 10000, cap = CAPS[epoch] ?? "10000000", router = TEST_ROUTER) =>
  Buffer.from(ml_dsa65.sign(reportMessage(router, epoch, 10000000, Buffer.from(commitmentHex, "hex"), 1, ratioBps, cap), attestor.secretKey)).toString("hex");
const msg = reportMessage(TEST_ROUTER, 1, 10000000, Buffer.from(commitment, "hex"), 1, 10000, "10000000");
const sig = ml_dsa65.sign(msg, attestor.secretKey);
console.log("msg len", msg.length, "verify", ml_dsa65.verify(sig, msg, attestor.publicKey));

// Real reserves proofs at the 10000 bps floor: 320 USDC stated reserves
// against 200 USDC liabilities; each epoch cap is proved <= liabilities.
const BASE = { ...REPORT_BASE, min_ratio_bps: "10000" };
const strip = (h) => h.replace(/^0x/, "");
const fixture = {
  attestor_pk: Buffer.from(attestor.publicKey).toString("hex"),
  treasurer_pk: Buffer.from(treasurer.publicKey).toString("hex"),
  report_sig: Buffer.from(sig).toString("hex"),
  possession_sig: Buffer.from(ml_dsa65.sign(Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0, 0, 0, 1]), Buffer.from(attestor.publicKey)]), attestor.secretKey)).toString("hex"),
  commitment, epoch: 1, valuation_price: 10000000, attestor_id: 1,
};
const vk = JSON.parse(fs.readFileSync(new URL("../circuits/reserves/verification_key.json", import.meta.url), "utf8"));
fixture.vk_alpha = strip(formatG1(vk.vk_alpha_1));
fixture.vk_beta = strip(formatG2(vk.vk_beta_2));
fixture.vk_gamma = strip(formatG2(vk.vk_gamma_2));
fixture.vk_delta = strip(formatG2(vk.vk_delta_2));
vk.IC.forEach((p, i) => { fixture[`vk_ic${i}`] = strip(formatG1(p)); });

const commitments = {};
for (const epoch of [5, 6]) {
  const report = { ...BASE, epoch: String(epoch), max_total_amount: CAPS[epoch] };
  const commitmentDec = await computeReservesCommitment(report);
  const commitmentHex = BigInt(commitmentDec).toString(16).padStart(64, "0");
  commitments[epoch] = commitmentHex;
  const { proof, publicSignals } = await generateReservesProof(report);
  if (BigInt(publicSignals[0]).toString(16).padStart(64, "0") !== commitmentHex) throw new Error("commitment mismatch");
  fixture[`commitment_epoch${epoch}`] = commitmentHex;
  fixture[`proof_epoch${epoch}_a`] = strip(formatG1(proof.pi_a));
  fixture[`proof_epoch${epoch}_b`] = strip(formatG2(proof.pi_b));
  fixture[`proof_epoch${epoch}_c`] = strip(formatG1(proof.pi_c));
  fixture[`sig_epoch${epoch}_ratio10000`] = sign(epoch, commitmentHex, 10000);
  console.log(`epoch ${epoch} proof + sig written`);
}
// Older epoch than 5, signed over the epoch-5 commitment (epoch check fires
// before proof signals are read, so no epoch-4 proof is needed).
fixture.sig_epoch4_ratio10000 = sign(4, commitments[5], 10000);
// Below-floor ratios at a fresh epoch, signed over the epoch-6 commitment.
fixture.sig_epoch7_ratio9999 = sign(7, commitments[6], 9999);
fixture.sig_epoch7_ratio0 = sign(7, commitments[6], 0);
// Epoch 0 is never acceptable: last_epoch starts at 0.
fixture.sig_epoch0_ratio10000 = sign(0, commitments[5], 10000);
// Same epoch-5 report signed for a different router: must trap on ours.
fixture.sig_epoch5_wrong_router = sign(5, commitments[5], 10000, CAPS[5],
  "CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB");

// Timelocked recovery: proposal 1, fixed recipient/amount/execute_after
// matching router_test.rs (proposed at 1700000000, delay 172800).
{
  const recipient = "CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ";
  fixture.recovery_sig = Buffer.from(ml_dsa65.sign(
    recoveryMessage(TEST_ROUTER, 1, recipient, 5000000, 1700172800), treasurer.secretKey)).toString("hex");
}
// Routes against epoch-5 (cap 1 USDC) and epoch-6 (cap 2 USDC)
// attestations. Attestation id derivation mirrors the router:
// sha256("SCRUB:ATTESTATION:V2:" || network_id || router || commitment ||
// epoch u64BE || id u32BE || cap i128BE).
{
  const { createHash } = await import("crypto");
  const attIdFor = (epoch) => {
    const e = Buffer.alloc(8); e.writeBigUInt64BE(BigInt(epoch));
    const cap = Buffer.alloc(16); cap.writeBigUInt64BE(BigInt(CAPS[epoch]), 8);
    return createHash("sha256").update(Buffer.concat([
      Buffer.from("SCRUB:ATTESTATION:V2:"), networkId(), Buffer.from(TEST_ROUTER),
      Buffer.from(commitments[epoch], "hex"), e, Buffer.from([0, 0, 0, 1]), cap,
    ])).digest();
  };
  const routeSig = (attId, nonce, amount = 10000000) => Buffer.from(ml_dsa65.sign(
    routeMessage(TEST_ROUTER, amount, 6, Buffer.alloc(32), nonce, 1800000000, attId, 0),
    treasurer.secretKey)).toString("hex");
  const att5 = attIdFor(5), att6 = attIdFor(6);
  fixture.route_attestation_id = att5.toString("hex");
  fixture.route_sig = routeSig(att5, 1);
  fixture.route_sig_nonce2 = routeSig(att5, 2);
  fixture.attestation_epoch6_id = att6.toString("hex");
  fixture.route_epoch6_sig = routeSig(att6, 3);
  // Route signed for a different router: must trap on ours.
  fixture.route_sig_wrong_router = Buffer.from(ml_dsa65.sign(
    routeMessage("CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB",
      10000000, 6, Buffer.alloc(32), 1, 1800000000, att5, 0),
    treasurer.secretKey)).toString("hex");
}
// Second attestor (id 2, fixed test seed 44) for registry add/overwrite
// tests: possession over "SCRUB:ATTESTOR:REGISTER:V1" || id2 || pk.
{
  const attestor2 = ml_dsa65.keygen(new Uint8Array(32).fill(44));
  fixture.attestor2_pk = Buffer.from(attestor2.publicKey).toString("hex");
  fixture.attestor2_possession_sig = Buffer.from(ml_dsa65.sign(
    Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0, 0, 0, 2]), Buffer.from(attestor2.publicKey)]),
    attestor2.secretKey)).toString("hex");
}
// Treasurer rotation proof-of-possession: throwaway attacker keypair
// (fixed test seed 33) signing the network/router-bound possession message.
{
  const attacker = ml_dsa65.keygen(new Uint8Array(32).fill(33));
  fixture.attacker_pk = Buffer.from(attacker.publicKey).toString("hex");
  fixture.attacker_possession_sig = Buffer.from(ml_dsa65.sign(
    treasurerPossessionMessage(TEST_ROUTER, Buffer.from(attacker.publicKey)),
    attacker.secretKey)).toString("hex");
}
fs.writeFileSync(new URL("../contracts/router/tests/router_fixture.json", import.meta.url), JSON.stringify(fixture, null, 2) + "\n");
console.log("written");
process.exit(0); // snarkjs workers would keep the process alive
