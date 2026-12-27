// Scrub ZK helper: Poseidon commitments, Groth16 proof generation,
// and byte formatting for a Soroban BN254 verifier.
//
// Byte formats (all big-endian, hex strings with a 0x prefix):
//   G1 point: 64 bytes  = x (32) || y (32)
//   G2 point: 128 bytes = x_imaginary (32) || x_real (32)
//                       || y_imaginary (32) || y_real (32)
//   public signal: 32 bytes each
//
// Why that G2 order: snarkjs proof JSON stores pi_b as
//   [[x_real, x_imaginary], [y_real, y_imaginary], [1, 0]]
// (ffjavascript Fp2 elements are [c0, c1] = c0 + c1*u, so index 0 is the
// real part and index 1 the imaginary part). Both the EVM pairing
// precompile and Soroban's BN254 host functions expect each Fp2
// coordinate serialised imaginary-part-first. This is exactly the swap
// snarkjs itself performs in groth16 exportSolidityCallData, which emits
// [[pi_b[0][1], pi_b[0][0]], [pi_b[1][1], pi_b[1][0]]] (verified against
// the installed snarkjs 0.7.x source, build/main.cjs). So formatting for
// Soroban means emitting pi_b[0][1], pi_b[0][0], pi_b[1][1], pi_b[1][0].
//
// Public signal order (snarkjs puts outputs first, then public inputs
// in declaration order):
//   reserves: [commitment, epoch, min_ratio_bps, max_total_amount]
//   position: [commitment, nullifier, amount, recipient]

import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const circuitsDir = path.join(here, "..");

export const DEFAULT_PATHS = {
  reservesWasm: path.join(circuitsDir, "build/reserves_js/reserves.wasm"),
  reservesZkey: path.join(circuitsDir, "build/reserves_final.zkey"),
  positionWasm: path.join(circuitsDir, "build/position_js/position.wasm"),
  positionZkey: path.join(circuitsDir, "build/position_final.zkey"),
};

// ---------------------------------------------------------------- Poseidon

let poseidonPromise = null;
function getPoseidon() {
  if (!poseidonPromise) poseidonPromise = buildPoseidon();
  return poseidonPromise;
}

/** Poseidon hash of an array of field elements. Returns a decimal string. */
export async function poseidonHash(inputs) {
  const poseidon = await getPoseidon();
  const hash = poseidon(inputs.map((x) => BigInt(x)));
  return poseidon.F.toString(hash);
}

/** commitment = Poseidon(balances[0..7], liabilities, epoch, max_total_amount, salt) */
export async function computeReservesCommitment({ balances, liabilities, epoch, salt, max_total_amount }) {
  if (!Array.isArray(balances) || balances.length !== 8) {
    throw new Error("balances must be an array of exactly 8 elements");
  }
  if (max_total_amount === undefined) throw new Error("max_total_amount is required");
  return poseidonHash([...balances, liabilities, epoch, max_total_amount, salt]);
}

/** commitment = Poseidon(secret, amount, salt) */
export async function computePositionCommitment({ secret, amount, salt }) {
  return poseidonHash([secret, amount, salt]);
}

/** nullifier = Poseidon(secret, 999983) */
export async function computeNullifier({ secret }) {
  return poseidonHash([secret, 999983n]);
}

// ---------------------------------------------------------------- formatting

/** One field element -> 32-byte big-endian hex (0x + 64 hex chars). */
export function fieldToHex32(value) {
  const v = BigInt(value);
  if (v < 0n || v >= (1n << 256n)) {
    throw new Error(`field element out of 32-byte range: ${value}`);
  }
  return "0x" + v.toString(16).padStart(64, "0");
}

function strip0x(hex) {
  return hex.startsWith("0x") ? hex.slice(2) : hex;
}

/** snarkjs G1 point [x, y, 1] -> 64-byte hex x||y. */
export function formatG1(point) {
  return "0x" + strip0x(fieldToHex32(point[0])) + strip0x(fieldToHex32(point[1]));
}

/**
 * snarkjs G2 point [[x_real, x_imag], [y_real, y_imag], [1, 0]]
 * -> 128-byte hex x_imag || x_real || y_imag || y_real
 * (Ethereum / Soroban order; see header comment).
 */
export function formatG2(point) {
  return (
    "0x" +
    strip0x(fieldToHex32(point[0][1])) + // x imaginary
    strip0x(fieldToHex32(point[0][0])) + // x real
    strip0x(fieldToHex32(point[1][1])) + // y imaginary
    strip0x(fieldToHex32(point[1][0])) //   y real
  );
}

/**
 * Format a snarkjs Groth16 proof + public signals for a Soroban BN254
 * verifier. Returns hex byte strings:
 *   { proofA (64B), proofB (128B), proofC (64B),
 *     proof (256B = A||B||C), publicSignals: [32B hex, ...] }
 */
export function formatProofForSoroban(proof, publicSignals) {
  const proofA = formatG1(proof.pi_a);
  const proofB = formatG2(proof.pi_b);
  const proofC = formatG1(proof.pi_c);
  return {
    proofA,
    proofB,
    proofC,
    proof: "0x" + strip0x(proofA) + strip0x(proofB) + strip0x(proofC),
    publicSignals: publicSignals.map(fieldToHex32),
  };
}

/**
 * Format a snarkjs verification_key.json for a Soroban BN254 verifier:
 * alpha (G1), beta/gamma/delta (G2, imaginary-first), IC points (G1[]).
 * IC[0] is the constant term; IC[i+1] multiplies public signal i.
 */
export function formatVerificationKeyForSoroban(vk) {
  return {
    alpha: formatG1(vk.vk_alpha_1),
    beta: formatG2(vk.vk_beta_2),
    gamma: formatG2(vk.vk_gamma_2),
    delta: formatG2(vk.vk_delta_2),
    ic: vk.IC.map(formatG1),
  };
}

// ---------------------------------------------------------------- proving

function normaliseReservesInput(input) {
  return {
    balances: input.balances.map(String),
    liabilities: String(input.liabilities),
    salt: String(input.salt),
    epoch: String(input.epoch),
    min_ratio_bps: String(input.min_ratio_bps),
    max_total_amount: String(input.max_total_amount),
  };
}

function normalisePositionInput(input) {
  return {
    secret: String(input.secret),
    salt: String(input.salt),
    amount: String(input.amount),
    recipient: String(input.recipient),
  };
}

/**
 * Generate a reserves proof.
 * input: { balances[8], liabilities, salt, epoch, min_ratio_bps, max_total_amount }
 * Returns { proof, publicSignals, commitment, formatted } where
 * formatted is formatProofForSoroban(proof, publicSignals).
 * Throws if the witness cannot be generated (e.g. reserves too low).
 */
export async function generateReservesProof(input, opts = {}) {
  const wasmPath = opts.wasmPath ?? DEFAULT_PATHS.reservesWasm;
  const zkeyPath = opts.zkeyPath ?? DEFAULT_PATHS.reservesZkey;
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    normaliseReservesInput(input),
    wasmPath,
    zkeyPath
  );
  return {
    proof,
    publicSignals,
    commitment: publicSignals[0],
    formatted: formatProofForSoroban(proof, publicSignals),
  };
}

/**
 * Generate a position withdrawal proof.
 * input: { secret, salt, amount, recipient }
 * Returns { proof, publicSignals, commitment, nullifier, formatted }.
 */
export async function generatePositionProof(input, opts = {}) {
  const wasmPath = opts.wasmPath ?? DEFAULT_PATHS.positionWasm;
  const zkeyPath = opts.zkeyPath ?? DEFAULT_PATHS.positionZkey;
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    normalisePositionInput(input),
    wasmPath,
    zkeyPath
  );
  return {
    proof,
    publicSignals,
    commitment: publicSignals[0],
    nullifier: publicSignals[1],
    formatted: formatProofForSoroban(proof, publicSignals),
  };
}

/** Verify a proof against a verification key object (snarkjs format). */
export async function verifyProof(vk, publicSignals, proof) {
  return snarkjs.groth16.verify(vk, publicSignals, proof);
}

/**
 * Terminate the BN254 curve worker threads snarkjs/ffjavascript spawns for
 * proving. Those workers keep the Node event loop alive forever, so a
 * process that generated a proof never exits on its own (this hung the EVM
 * test suite in CI after every test had passed). Call this once proving is
 * done and the process should be allowed to exit; do not generate further
 * proofs afterwards in the same process.
 */
export async function terminateProvingCurve() {
  const curve = await snarkjs.curves.getCurveFromName("bn128");
  await curve.terminate();
}
