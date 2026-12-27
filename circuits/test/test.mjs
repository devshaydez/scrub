// Scrub circuits test suite. Run: npm test   (after npm run build)
// Prints PASS/FAIL per check and a final count; exits non-zero on failure.
// Measures prove times for the valid cases.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeReservesCommitment,
  computePositionCommitment,
  computeNullifier,
  generateReservesProof,
  generatePositionProof,
  verifyProof,
  formatProofForSoroban,
  formatVerificationKeyForSoroban,
  fieldToHex32,
} from "../lib/scrub-zk.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const reservesVk = JSON.parse(readFileSync(path.join(root, "reserves/verification_key.json"), "utf8"));
const positionVk = JSON.parse(readFileSync(path.join(root, "position/verification_key.json"), "utf8"));
const reservesInput = JSON.parse(readFileSync(path.join(root, "examples/reserves-input.json"), "utf8"));
const positionInput = JSON.parse(readFileSync(path.join(root, "examples/position-input.json"), "utf8"));

let passed = 0;
let failed = 0;
function check(name, cond, extra = "") {
  if (cond) {
    passed++;
    console.log(`PASS  ${name}${extra ? "  " + extra : ""}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${extra ? "  " + extra : ""}`);
  }
}
async function checkThrows(name, fn) {
  try {
    await fn();
    check(name, false, "(did not throw)");
  } catch (e) {
    check(name, true, `(threw: ${String(e.message || e).slice(0, 90)})`);
  }
}
const byteLen = (hex) => (hex.length - 2) / 2;

const timings = {};

// ---------------------------------------------------------- reserves valid
{
  const t0 = performance.now();
  var reserves = await generateReservesProof(reservesInput);
  timings.reservesProveMs = Math.round(performance.now() - t0);
  console.log(`reserves prove time: ${timings.reservesProveMs} ms`);
  console.log(`reserves publicSignals: ${JSON.stringify(reserves.publicSignals)}`);

  check("reserves: valid proof verifies", await verifyProof(reservesVk, reserves.publicSignals, reserves.proof));
  const expected = await computeReservesCommitment(reservesInput);
  check("reserves: commitment matches circomlibjs Poseidon", reserves.commitment === expected);
  check(
    "reserves: public signals are [commitment, epoch, min_ratio_bps, max_total_amount]",
    reserves.publicSignals[1] === reservesInput.epoch &&
      reserves.publicSignals[2] === reservesInput.min_ratio_bps &&
      reserves.publicSignals[3] === reservesInput.max_total_amount
  );
}

// Exact-boundary valid case: sum * 10000 == liabilities * min_ratio_bps.
{
  const boundary = {
    balances: ["150000", "0", "0", "0", "0", "0", "0", "0"],
    liabilities: "100000",
    salt: "42",
    epoch: "8",
    min_ratio_bps: "15000",
    max_total_amount: "100000",
  };
  const r = await generateReservesProof(boundary);
  check("reserves: exact 150% boundary proof verifies", await verifyProof(reservesVk, r.publicSignals, r.proof));
}

// -------------------------------------------------------- reserves negative
// Below liabilities: sum 1.6M, liabilities 2M at 100% -> must not prove.
await checkThrows("reserves: balances below liabilities fails to prove", () =>
  generateReservesProof({ ...reservesInput, liabilities: "2000000", min_ratio_bps: "10000" })
);
// Above liabilities but below required ratio: 160% actual, 200% required.
await checkThrows("reserves: below required ratio (160% < 200%) fails to prove", () =>
  generateReservesProof({ ...reservesInput, min_ratio_bps: "20000" })
);
// One unit below the exact boundary.
await checkThrows("reserves: one unit below boundary fails to prove", () =>
  generateReservesProof({
    balances: ["149999", "0", "0", "0", "0", "0", "0", "0"],
    liabilities: "100000",
    salt: "42",
    epoch: "8",
    min_ratio_bps: "15000",
    max_total_amount: "100000",
  })
);
// Attestation total cap above liabilities cannot prove; cap equal to
// liabilities can (boundary case above uses cap == liabilities).
await checkThrows("reserves: max_total_amount above liabilities fails to prove", () =>
  generateReservesProof({ ...reservesInput, max_total_amount: "1000001" })
);
// min_ratio_bps above the 20000 bound.
await checkThrows("reserves: min_ratio_bps = 20001 rejected", () =>
  generateReservesProof({ ...reservesInput, min_ratio_bps: "20001" })
);
// Balance at 2^64 (one past the 64-bit range check).
await checkThrows("reserves: balance = 2^64 rejected by range check", () =>
  generateReservesProof({
    ...reservesInput,
    balances: [(1n << 64n).toString(), "0", "0", "0", "0", "0", "0", "0"],
  })
);

// Tampered public inputs must fail verification.
{
  const tamperedEpoch = [...reserves.publicSignals];
  tamperedEpoch[1] = (BigInt(tamperedEpoch[1]) + 1n).toString();
  check(
    "reserves: tampered epoch public signal fails verification",
    !(await verifyProof(reservesVk, tamperedEpoch, reserves.proof))
  );

  const tamperedRatio = [...reserves.publicSignals];
  tamperedRatio[2] = "10000";
  check(
    "reserves: tampered min_ratio_bps public signal fails verification",
    !(await verifyProof(reservesVk, tamperedRatio, reserves.proof))
  );

  const tamperedCap = [...reserves.publicSignals];
  tamperedCap[3] = (BigInt(tamperedCap[3]) + 1n).toString();
  check(
    "reserves: tampered max_total_amount public signal fails verification",
    !(await verifyProof(reservesVk, tamperedCap, reserves.proof))
  );

  const tamperedCommitment = [...reserves.publicSignals];
  tamperedCommitment[0] = (BigInt(tamperedCommitment[0]) + 1n).toString();
  check(
    "reserves: tampered commitment public signal fails verification",
    !(await verifyProof(reservesVk, tamperedCommitment, reserves.proof))
  );
}

// Wrong-epoch commitment mismatch: the commitment for epoch 7 does not
// equal the commitment recomputed for epoch 8 with identical balances,
// so a stale-epoch proof cannot be presented as a fresh-epoch one.
{
  const epoch7 = await computeReservesCommitment(reservesInput);
  const epoch8 = await computeReservesCommitment({ ...reservesInput, epoch: "8" });
  check("reserves: wrong-epoch commitment differs (epoch 7 != epoch 8)", epoch7 !== epoch8);
  check("reserves: proof commitment is the epoch-7 commitment", reserves.commitment === epoch7);
}

// ---------------------------------------------------------- position valid
{
  const t0 = performance.now();
  var position = await generatePositionProof(positionInput);
  timings.positionProveMs = Math.round(performance.now() - t0);
  console.log(`position prove time: ${timings.positionProveMs} ms`);
  console.log(`position publicSignals: ${JSON.stringify(position.publicSignals)}`);

  check("position: valid proof verifies", await verifyProof(positionVk, position.publicSignals, position.proof));
  check(
    "position: commitment matches circomlibjs Poseidon(secret, amount, salt)",
    position.commitment === (await computePositionCommitment(positionInput))
  );
  check(
    "position: nullifier matches circomlibjs Poseidon(secret, 999983)",
    position.nullifier === (await computeNullifier(positionInput))
  );
  check(
    "position: public signals are [commitment, nullifier, amount, recipient]",
    position.publicSignals[2] === positionInput.amount &&
      position.publicSignals[3] === positionInput.recipient
  );
}

// -------------------------------------------------------- position negative
{
  const tamperedRecipient = [...position.publicSignals];
  tamperedRecipient[3] = (BigInt(tamperedRecipient[3]) + 1n).toString();
  check(
    "position: tampered recipient fails verification (recipient is bound)",
    !(await verifyProof(positionVk, tamperedRecipient, position.proof))
  );

  const tamperedAmount = [...position.publicSignals];
  tamperedAmount[2] = (BigInt(tamperedAmount[2]) + 1n).toString();
  check(
    "position: tampered amount fails verification",
    !(await verifyProof(positionVk, tamperedAmount, position.proof))
  );

  const tamperedNullifier = [...position.publicSignals];
  tamperedNullifier[1] = (BigInt(tamperedNullifier[1]) + 1n).toString();
  check(
    "position: tampered nullifier fails verification",
    !(await verifyProof(positionVk, tamperedNullifier, position.proof))
  );
}

// Amount at 2^64 must be rejected by the range check.
await checkThrows("position: amount = 2^64 rejected by range check", () =>
  generatePositionProof({ ...positionInput, amount: (1n << 64n).toString() })
);

// Same secret, different salt/amount: same nullifier (double-spend is
// detectable), different commitment.
{
  const again = await generatePositionProof({ ...positionInput, salt: "111", amount: "999" });
  check("position: same secret gives same nullifier", again.nullifier === position.nullifier);
  check("position: different amount/salt gives different commitment", again.commitment !== position.commitment);
}

// ------------------------------------------------------------- formatting
{
  for (const [name, r, nSignals] of [
    ["reserves", reserves, 4],
    ["position", position, 4],
  ]) {
    const f = r.formatted;
    check(`${name} format: proofA is 64 bytes`, byteLen(f.proofA) === 64);
    check(`${name} format: proofB is 128 bytes`, byteLen(f.proofB) === 128);
    check(`${name} format: proofC is 64 bytes`, byteLen(f.proofC) === 64);
    check(`${name} format: concatenated proof is 256 bytes`, byteLen(f.proof) === 256);
    check(
      `${name} format: ${nSignals} public signals, 32 bytes each`,
      f.publicSignals.length === nSignals && f.publicSignals.every((s) => byteLen(s) === 32)
    );
    // G1 bytes are exactly x||y of pi_a, big-endian.
    check(
      `${name} format: proofA == pi_a.x || pi_a.y`,
      f.proofA === "0x" + fieldToHex32(r.proof.pi_a[0]).slice(2) + fieldToHex32(r.proof.pi_a[1]).slice(2)
    );
    // G2 bytes are x_imag||x_real||y_imag||y_real, i.e. pi_b pairs swapped
    // relative to snarkjs JSON order [real, imag] (Ethereum/Soroban order).
    const expectedB =
      "0x" +
      fieldToHex32(r.proof.pi_b[0][1]).slice(2) +
      fieldToHex32(r.proof.pi_b[0][0]).slice(2) +
      fieldToHex32(r.proof.pi_b[1][1]).slice(2) +
      fieldToHex32(r.proof.pi_b[1][0]).slice(2);
    check(`${name} format: proofB == x_imag||x_real||y_imag||y_real`, f.proofB === expectedB);
    // Public signal bytes round-trip to the decimal values.
    check(
      `${name} format: public signal bytes round-trip`,
      f.publicSignals.every((hex, i) => BigInt(hex).toString() === r.publicSignals[i])
    );
  }

  // formatProofForSoroban as a standalone export agrees with the helper.
  const f2 = formatProofForSoroban(position.proof, position.publicSignals);
  check("format: standalone formatProofForSoroban matches helper output", f2.proof === position.formatted.proof);

  const vkF = formatVerificationKeyForSoroban(positionVk);
  check(
    "format: position vk alpha 64B, beta/gamma/delta 128B, IC has 5 G1 points",
    byteLen(vkF.alpha) === 64 &&
      byteLen(vkF.beta) === 128 &&
      byteLen(vkF.gamma) === 128 &&
      byteLen(vkF.delta) === 128 &&
      vkF.ic.length === 5 &&
      vkF.ic.every((p) => byteLen(p) === 64)
  );
  const vkR = formatVerificationKeyForSoroban(reservesVk);
  check("format: reserves vk IC has 5 G1 points (4 public signals + constant)", vkR.ic.length === 5);
}


// ------------------------------------------- property / fuzz-style sweep
// Deterministic seeded PRNG (mulberry32) so CI reproduces exactly.
// Invariant: a reserves proof exists iff sum(balances)*10000 >=
// liabilities*min_ratio_bps (within circuit range bounds), and the
// commitment binds epoch and salt.
{
  let seed = 0x5eed1234;
  const rand = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let validOk = 0, invalidRejected = 0, bindingOk = 0;
  for (let i = 0; i < 12; i++) {
    const balances = Array.from({ length: 8 }, () => Math.floor(rand() * 500000));
    const sum = balances.reduce((a, b) => a + b, 0);
    const ratio = 10000 + Math.floor(rand() * 5000);
    const maxLiab = Math.floor((sum * 10000) / ratio);
    const liabilities = Math.max(1, Math.floor(maxLiab * (0.5 + rand() * 0.5)));
    const input = {
      balances: balances.map(String), liabilities: String(liabilities),
      salt: String(1000 + i), epoch: String(20 + i), min_ratio_bps: String(ratio),
      max_total_amount: String(liabilities),
    };
    const r = await generateReservesProof(input);
    if (await verifyProof(reservesVk, r.publicSignals, r.proof)) validOk++;
    const c1 = await computeReservesCommitment(input);
    const cEpoch = await computeReservesCommitment({ ...input, epoch: String(21 + i) });
    const cSalt = await computeReservesCommitment({ ...input, salt: String(2000 + i) });
    const cCap = await computeReservesCommitment({ ...input, max_total_amount: String(liabilities - 1) });
    if (c1 !== cEpoch && c1 !== cSalt && c1 !== cCap) bindingOk++;
    // One unit over the maximum liabilities must not prove.
    try {
      await generateReservesProof({ ...input, liabilities: String(maxLiab + 1) });
    } catch { invalidRejected++; }
  }
  check("property: 12 seeded valid reserves cases prove and verify", validOk === 12, `(${validOk}/12)`);
  check("property: 12 seeded over-liability cases rejected", invalidRejected === 12, `(${invalidRejected}/12)`);
  check("property: commitment binds epoch, salt and cap in all seeded cases", bindingOk === 12, `(${bindingOk}/12)`);
}

console.log(`\nprove times: reserves ${timings.reservesProveMs} ms, position ${timings.positionProveMs} ms`);
console.log(`RESULT: ${passed} passed, ${failed} failed, ${passed + failed} total`);
process.exit(failed === 0 ? 0 : 1);
