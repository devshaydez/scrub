# Scrub circuits

Two Circom Groth16 circuits over BN254 for Scrub, the proof-gated
treasury router. Both are fully built and tested locally with snarkjs:
valid proofs verify, and the negative cases in `test/test.mjs` fail the
way they should.

## Circuits

### `reserves.circom`

Proves reserves cover liabilities at a required ratio, without revealing
the balances.

| | |
|---|---|
| Private inputs | `balances[8]`, `liabilities`, `salt` |
| Public inputs | `epoch`, `min_ratio_bps`, `max_total_amount` |
| Output | `commitment = Poseidon(balances[0..7], liabilities, epoch, max_total_amount, salt)` (12 inputs) |
| Public signals | `[commitment, epoch, min_ratio_bps, max_total_amount]` |

Constraints:

- Every balance and `liabilities` is range-checked to 64 bits
  (`Num2Bits(64)`); `epoch` is also bounded to 64 bits.
- `min_ratio_bps <= 20000` (200%): range-checked to 15 bits, then
  `LessEqThan(15)` against 20000. That comparator is sound here because
  both operands are below 2^15 before it runs.
- Coverage: `sum(balances) * 10000 >= liabilities * min_ratio_bps`.
- Attestation total cap: `max_total_amount <= liabilities`, proved by
  decomposing `liabilities - max_total_amount` with `Num2Bits(64)`. The
  router tracks routed total against this cap across every route.

Soundness of the coverage inequality: no comparator template is used for
it, because the products are far wider than any single input
(`sum(balances) < 2^67`, so the left side is `< 2^81`; the right side is
`< 2^79`). Instead the circuit decomposes
`diff = sum(balances) * 10000 - liabilities * min_ratio_bps` with
`Num2Bits(81)`. If `diff >= 0` then `diff < 2^81` and the decomposition
exists. If `diff < 0`, then as a BN254 field element it equals
`p - |diff|` with `|diff| < 2^79`, i.e. it lies in `(p - 2^79, p)` where
`p ~ 2^254`, so it cannot equal any 81-bit value and no witness exists.
There is no truncation and no wraparound alias.

### `position.circom`

Commitment-based position withdrawal: proves knowledge of the secret
behind a committed position, reveals a nullifier so the vault can reject
a second spend, and binds the payout `amount` and `recipient`.

| | |
|---|---|
| Private inputs | `secret`, `salt` |
| Public inputs | `amount`, `recipient` (field element) |
| Outputs | `commitment = Poseidon(secret, amount, salt)`, `nullifier = Poseidon(secret, 999983)` |
| Public signals | `[commitment, nullifier, amount, recipient]` |

`amount` is range-checked to 64 bits. `recipient` does not appear in
either hash, so the circuit adds `recipientSquare <== recipient *
recipient` to create a real quadratic constraint containing the
recipient signal; without it the compiler could optimise the public
input out of the R1CS and a proof could be replayed to a different
recipient. The test suite proves the binding works: tampering with the
recipient public signal makes verification fail.

## Sizes and timings

Measured on the build machine (circom 2.2.3, snarkjs 0.7.6, circomlib 2.0.5, circomlibjs 0.1.7, node 24)
during the run recorded in the test output:

| Circuit | Non-linear constraints | Linear constraints | Total | Wires | Prove time |
|---|---|---|---|---|---|
| reserves | 1388 | 1126 | 2514 | 2512 | ~1.3-1.9 s (1258 ms and 1911 ms in two test runs) |
| position | 572 | 616 | 1188 | 1192 | ~0.5-0.7 s (511 ms and 702 ms in two test runs) |

Prove time is `snarkjs.groth16.fullProve` (witness generation + proving)
for the sample inputs in `examples/`, as measured by `npm test`. Treat
it as an order-of-magnitude figure for this machine, not a benchmark.

Large artifacts live in `build/` (gitignored at the repo root):
`pot13_final.ptau`, `*_final.zkey`, `*.r1cs`, `*_js/*.wasm`. Sizes from
the build that produced the committed keys: `pot13_final.ptau` 9.1M, `reserves_final.zkey` 1.1M, `position_final.zkey` 556K, `reserves.r1cs` 352K, `position.r1cs` 160K, `reserves.wasm` 2.7M, `position.wasm` 2.1M (`build/` totals 24M including intermediate ptau/zkey files).

Committed (not in `build/`): `reserves/verification_key.json`,
`position/verification_key.json`, and `position/PositionVerifier.sol`
(the snarkjs Solidity verifier for the position circuit, for the EVM
vault to integrate).

## Trusted setup disclosure

Three phase-2 contributions with published transcript and pinned verification-key hashes; an independent multi-party ceremony is the production step:

- Powers of tau: BN254, power 13 (supports up to 8192 constraints;
  reserves needs 2199), generated locally by `build.sh`.
- One contribution to the powers of tau on the build machine, then on
  21 Dec 2026 **three sequential phase-2 contributions** to each
  circuit-specific zkey (`snarkjs zkey contribute`, contributors named
  contributor-1/2/3-not-independent), verified with `snarkjs zkey verify`
  for both circuits; transcript and hashes in
  `docs/CEREMONY_TRANSCRIPT.md`. Contributors were **not independent**
  (same operator and machine), so this is still not a production
  multi-party ceremony.
- Consequence: whoever ran that build, if they kept their toxic waste,
  could forge proofs for both circuits. These are test keys for a
  hackathon demo. Never use them where real funds depend on proof
  soundness; a real deployment needs a proper multi-party ceremony (or
  a universal-setup / transparent proof system).

## Reproduce from a fresh clone

Prerequisites: node 24 + npm, and circom 2.2.3 on PATH or at
`~/.local/bin/circom` (override with `CIRCOM=/path/to/circom`).

```sh
cd circuits
npm install
npm run build   # compile, powers of tau, groth16 setup, export keys + Solidity verifier
npm test        # valid + negative tests, formatting checks; prints pass/fail counts
```

`build.sh` reuses `build/pot13_final.ptau` and the `*_final.zkey` files
if they already exist, so re-running it does not silently rotate the
keys away from the committed verification keys and Solidity verifier.
`FORCE_SETUP=1 npm run build` redoes the whole setup with fresh entropy;
that produces new proving/verification keys and a new
`PositionVerifier.sol`, which must then be committed together. Note a
fresh clone has no `build/` directory, so its first build creates new
keys that will differ from the committed ones; the committed
`verification_key.json` files and `PositionVerifier.sol` are the ones
matching the proving keys used for the demo deployment.

## JS helper: `lib/scrub-zk.mjs`

Exports:

- `computeReservesCommitment({balances, liabilities, epoch, salt})`,
  `computePositionCommitment({secret, amount, salt})`,
  `computeNullifier({secret})`, `poseidonHash(inputs)` — Poseidon via
  circomlibjs, returns decimal strings matching the circuits.
- `generateReservesProof(input)` / `generatePositionProof(input)` —
  snarkjs `fullProve` against `build/` artifacts (paths overridable via
  options). Returns `{proof, publicSignals, commitment, [nullifier,]
  formatted}`. Throws when no witness exists (e.g. reserves too low).
- `formatProofForSoroban(proof, publicSignals)` — hex byte strings for
  a Soroban BN254 verifier: `proofA`/`proofC` are 64-byte G1 points
  (`x || y`, big-endian), `proofB` is the 128-byte G2 point, `proof` is
  the 256-byte concatenation `A || B || C`, and `publicSignals` are
  32-byte big-endian each.
- `formatVerificationKeyForSoroban(vk)`, `formatG1`, `formatG2`,
  `fieldToHex32`, `verifyProof`.

G2 byte order: `x_imaginary || x_real || y_imaginary || y_real` (the
Ethereum / Soroban order). snarkjs proof JSON stores `pi_b` as
`[[x_real, x_imaginary], [y_real, y_imaginary], [1, 0]]` because
ffjavascript Fp2 elements are `[c0, c1] = c0 + c1*u`. The EVM pairing
precompile and Soroban's BN254 host functions both want each Fp2
coordinate imaginary-part-first, which is exactly the pair swap snarkjs
performs in its own `groth16 exportSolidityCallData`
(`[[pi_b[0][1], pi_b[0][0]], [pi_b[1][1], pi_b[1][0]]]`; verified
against the installed snarkjs 0.7.6 source). The formatter therefore emits
`pi_b[0][1], pi_b[0][0], pi_b[1][1], pi_b[1][0]`, and the test suite
checks the byte layout explicitly.

## Tests

`npm test` runs `test/test.mjs`: 43 checks covering

- valid reserves and position proofs verifying locally, commitments and
  nullifier matching circomlibjs Poseidon, public signal order;
- exact-boundary reserves (exactly 150%) proving, and one unit below
  the boundary failing;
- reserves below liabilities, below the required ratio,
  `min_ratio_bps = 20001`, and a 2^64 balance all failing to prove;
- tampered epoch / ratio / commitment / recipient / amount / nullifier
  public signals all failing verification;
- wrong-epoch commitment mismatch (epoch 7 commitment != epoch 8
  commitment for identical balances, so a stale proof is not a fresh
  one);
- same secret giving the same nullifier across different amount/salt
  (double-spend detectability), with different commitments;
- Soroban byte formatting lengths, G1/G2 byte order, public-signal
  round-trip, and verification-key formatting.

## Honest limits

- Groth16 over BN254 is **not post-quantum**: a large quantum computer
  running Shor's algorithm breaks BN254 discrete logs and could forge
  proofs. (Scrub's ML-DSA-65 authorisation is the post-quantum
  layer; these circuits are not.)
- A reserves proof shows that the *stated* private balances cover the
  *stated* liabilities at the required ratio, and binds them to the
  commitment and epoch. It does **not** show the balances are true:
  nothing here proves the treasury actually holds those assets. That
  needs the balances to be anchored to on-chain state, an attestation,
  or a proof of reserves over actual accounts, which is out of scope
  for these circuits.
- The position circuit proves knowledge of a secret behind a
  commitment and reveals its nullifier; it does not by itself prove the
  commitment was ever funded. The vault must only honour commitments it
  recorded at deposit time, and must record spent nullifiers.
- `recipient` is a field element. The vault and the prover must agree on
  the encoding (e.g. a hash of the destination address); the circuit
  binds whatever value is used, but cannot check it is a real address.
- Non-independent-contributor trusted setup, as disclosed above.
