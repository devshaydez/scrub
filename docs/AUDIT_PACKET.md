# Audit packet for an independent auditor

Internal security work is evidenced below: tests, property sweeps, bad
routes blocked live, CI dependency and static audits. An independent
audit has not yet been performed; this packet is the handover for one,
and external audit is the mainnet gate.

- Evidence: `node ops/audit-packet.mjs` (JSON) or `--csv`; headline route,
  hashes, verifier command, recorded limits.
- Verify: `node cli/bin/scrub.js verify`, `node cli/bin/scrub.js break-it`,
  `node scripts/check-links.mjs`, `make test`.
- Trusted setup: three phase-2 contributions with published transcript
  and pinned verification-key hashes (`docs/CEREMONY_TRANSCRIPT.md`);
  contributors were not independent, and an independent multi-party
  ceremony is the production step. `node ops/ceremony.mjs` is local ceremony tooling
  proof with a hash-chain transcript and pinned verification-key hashes.
- Deployment record: `deployments.json` is the source of truth for current
  contract IDs and hashes; previous deployments are labeled there and in
  `deployments.v1.json`.

## Invariants checked

- USDC leaves the router only through a gated `route` or timelocked
  recovery. Recovery: admin proposes, 48-hour public delay
  (`RecoveryTooEarly` #27 before it), execution needs admin authorization
  plus the treasurer ML-DSA-65 signature over the exact stored proposal,
  admin can cancel before execution, proposal is removed before transfer
  so it cannot execute twice. No instant or single-key drain.
- Report epochs strictly increase (`EpochReplay` #24); a failed
  attestation does not consume its epoch.
- Signed `min_ratio_bps` has an on-chain floor of 10000 bps
  (`ReserveRatioTooLow` #25), checked before the proof.
- Reserve balance covers proved cap x signed ratio at route time, priced by fresh quorum (`ReserveShortfall` #34); wrong token, stale price and drained reserve tested.
- 2-of-3 distinct active attestors; duplicate and unregistered signers
  rejected. Bad ML-DSA-65 signatures trap in the CAP-87 host function; no
  contract error code exists for them by design.
- Route nonce is single-use and consumed before the CCTP call; expired,
  paused, over-cap, non-allowlisted destination/vault and non-CCTP rail
  routes revert with named errors. Policy checks run before attestation
  lookup and signature verification, so cheap refusals happen first.

## Adversarial, boundary and property coverage

- Live attack lab: 21 bad routes blocked on testnet, each by a named gate
  (16 via `make attack`, duplicate signer in the evidence matrix), plus a
  52-row evidence matrix (21 PASS, 31 BLOCKED) with a transaction hash per
  row. See [EVIDENCE.md](EVIDENCE.md).
- Live break-it: `node cli/bin/scrub.js break-it` creates a throwaway
  friendbot account and simulates one-signature, over-cap and
  stale/bad-signature requests against the deployed router. Simulations
  only; nothing submitted, no funds move.
- Router property sweep: 64 seeded pseudo-random amount/elapsed cases;
  recovery never executes before the delay and proposal IDs strictly
  increase (`property_recovery_never_executes_before_delay`).
- Circuit property sweep: 12 seeded valid reserves cases prove and verify,
  12 over-liability cases are rejected at proving time, and the commitment
  binds epoch and salt in all 12.
- Boundary cases: recovery amount 0 and negative rejected, unknown and
  cancelled proposal IDs return `RecoveryNotFound` #26, execution at the
  exact delay succeeds with a real SAC transfer in contract tests.
- Access control: propose without admin auth traps; wrong treasurer
  signature traps after the delay; admin functions require auth; admin
  rotation is timelocked with guardian veto; quorum limit changes are bounded
  (`LimitOutOfBounds` #23) and evented.
- Reentrancy: Soroban SAC transfer has no recipient callback (unlike
  ERC777); recovery removes the proposal before transferring and route
  consumes the nonce before the CCTP call, so neither path can be replayed
  or reentered to move funds twice.

## Static and dependency analysis

- Rust: `cargo fmt --check` and `cargo clippy --workspace --all-targets --
  -D warnings` run in CI.
- Cargo audit: two advisories are ignored with reason, both arriving only
  through `soroban-env-host` (host/test side of soroban-sdk, not in the
  deployed wasm): RUSTSEC-2026-0387 (crypto-bigint timing, via k256) and
  RUSTSEC-2026-0620 (curve25519-dalek AVX-512 backend only; builds use
  stable Rust without that backend). No patched versions are reachable
  within soroban-sdk 30's dependency constraints.
- Security workflow (`.github/workflows/security.yml`): npm audit at high
  severity or above, production dependencies only (`--omit=dev`), for cli,
  circuits, evm, frontend and scripts; test-only tooling (for example
  ganache) is excluded and never ships; RustSec
  `cargo audit`; CodeQL for JavaScript/TypeScript. Local npm audit was
  blocked by registry policy during preparation, so dependency audit
  results come from CI, not a local claim.
- Tests: 185 passing (74 contract, 22 CLI, 48 circuit, 29 EVM, 12 ops); property sweeps counted separately.

## Known limits for the auditor

Initial attestors fixed in the registry constructor (one operator could
hold multiple attestor IDs), admin is a 2-of-2 multisig with timelocked
loosening changes and guardian veto though one operator holds the keys on
testnet, privately supplied balances do not prove assets exist
so trust rests on attestors, trusted setup per the transcript above, G2
validation only as far as the pairing host function enforces; external
audit is the mainnet gate.
Full list in [LIMITS.md](LIMITS.md).

## G2 validation and threat model (Groth16 verifier)

Source read for this section: `verify_groth16` in
`contracts/common/src/lib.rs`. This states exactly what the code does,
no more.

What the code checks itself, before any pairing:

- Shape: the verification key IC list length must equal the public
  signal count plus one, otherwise verification returns false.
- Infinity rejection: an all-zero point is rejected for every point in
  the proof and the key, namely proof A (G1), proof B (G2), proof C
  (G1), VK alpha (G1), VK beta, gamma and delta (G2), and every IC
  point (G1). An all-zero proof against an all-zero VK therefore cannot
  satisfy the pairing equation trivially.
- G1 on-curve: proof A, proof C, VK alpha and every IC point are
  checked with the host function `g1_is_on_curve`. The combined point
  vk_x is built with the host `g1_mul` and `g1_add` functions.

What the code does not check itself:

- G2 on-curve and subgroup membership: proof B and VK beta, gamma and
  delta receive no on-curve or subgroup check in Scrub code. Per the
  comment at the call site, soroban-sdk 30 exposes no
  `g2_is_on_curve` or subgroup host function, only `g1_is_on_curve`
  and `pairing_check`. The G2 points are passed to
  `Bn254G2Affine::from_bytes` and then into `pairing_check`, so G2
  on-curve and subgroup validation is exactly whatever the pairing
  host function enforces. Infinity G2 points are the one G2 case the
  code rejects itself, via the all-zero check above.

Threat model consequence, stated plainly: if the pairing host function
accepted a G2 point that is off-curve or outside the correct subgroup
(small order / torsion component) and still returned a pairing result,
Scrub code would not independently reject that point before the
pairing check. The defence in that case rests entirely on the host
rejecting the point or on the pairing equation failing. This is a
stated host limit in the code, and it is one of the items an external
auditor should probe directly against the host: submit proofs and VKs
carrying off-curve and small-order G2 points and record whether
`pairing_check` rejects them.

Test coverage honesty: no torsion, small-order or G2 subgroup test
exists in this repo. A search for torsion, subgroup and small-order
across `contracts/`, `circuits/test/`, `cli/test/`, `evm/test/` and
`ops/test/` returns only the explanatory comment in
`contracts/common/src/lib.rs`. No such test is claimed here.

Offline rechecks added for the auditor:

- `node scripts/judge.mjs` (or `--fast`): zero-dependency, no network,
  no keys. It rechecks the recorded evidence in `deployments.json`:
  the 52-row evidence matrix recounts to 21 PASS and 31 BLOCKED, all
  19 recorded attacks are BLOCKED, headline hashes are present and
  well formed, burn equals minted plus fee (1.00 = 0.94 + 0.06 USDC),
  routeId is consistent across the record, and the recorded test
  counts sum to the recorded total. Exit 0 on pass, 1 on a failed
  check, 2 on bad usage. It proves the record is internally coherent;
  live hash verification stays with `node cli/bin/scrub.js verify`.
- `node --test ops/test/invariants.test.mjs`: seeded deterministic
  model sweep (512 scenarios, 17,665 operation cases) asserting no
  burn unless all gates pass, routed_total monotonic and within the
  proved cap, old epochs never route after a newer epoch, burn equals
  minted plus fee, and recovery never executes before its delay, plus
  recorded-evidence invariants from `deployments.json`. This is a
  model plus recorded evidence; contract enforcement of the same
  invariants is in the router tests named below.

## Claim to test to transaction mapping

| Claim | Test or recheck | Recorded tx (deployments.json evidence matrix) |
| --- | --- | --- |
| Proof bound to a different report is refused (CommitmentMismatch #3) | `commitment_mismatch_rejected_after_valid_signature`, `bad_proof_rejected_after_valid_signature_and_commitment` (contracts/router/tests/router_test.rs) | matrix "proof bound to a different report" BLOCKED `8c299f267e758996372360bd6f3f2c93351300e93a51384f61ef8332316da442` |
| Routes cannot exceed the proved attestation total cap (AttestationCapExceeded #32) | `attestation_total_cap_blocks_split_routes` (router tests) | matrix "amount over attestation total cap" BLOCKED `a9453f6b4c36e8a2992edfda1afc4bccac732c1396703745183cae9940dd7c0b` |
| A new epoch revokes the old attestation (AttestationRevoked #33) | `new_epoch_revokes_old_attestation` (router tests) | matrix "route on revoked old epoch" BLOCKED `83dbfff56595960d0acf98f00af436eb70625c7bee08dc59a96791b57979a086` |
| Reserve balance below cap x ratio at route time blocks the route (ReserveShortfall #34) | `reserve_shortfall_blocks_route`, `reserves_moved_after_attestation_block_then_refill_passes`, `wrong_token_balance_does_not_count_as_reserves` (router tests) | matrix "reserve shortfall" BLOCKED `c4c77da8f23faa3842b9ba5270184ad7a93d50d2c029c40189aa232a296ae050` |
| Broken USDC peg blocks the route (PegBroken #19) | `peg_gate_blocks_depeg`, `peg_gate_blocks_single_reader_depeg` (contracts/quorum/tests/quorum_test.rs) | matrix "USDC peg broken" BLOCKED `e18967829f9c71aad7c02ecf7855088d6b232b76877291863bc86af45e1f1c19` |
| Attestation needs 2-of-3 distinct active attestors | `threshold_not_met_with_single_signer`, `duplicate_signer_rejected`, `inactive_attestor_rejected` (router tests) | matrix "only one attestor signature" BLOCKED `9e3f800377826048073bf96c80243689ccb82f082316ba55769c916067a9548e`; matrix "duplicate attestor signer" BLOCKED `a7d7bc8878415db0a82a82ba4d50494f7c118222e6e31de432cfbe8fd6f90508` |
| Signatures are bound to network and router | `report_signature_for_other_router_traps`, `report_signature_for_other_network_traps`, `route_signature_for_other_router_traps` (router tests) | matrix "report signature for other router" BLOCKED `e36a2bf4e0991e7a7fd9946be0f6b5124f51bf7ad8704a1af0939b7afeb311ef` |
| Recovery cannot execute before the 48-hour delay (RecoveryTooEarly #27) | `property_recovery_never_executes_before_delay`, `recovery_too_early_then_executes_after_delay_with_treasurer_sig` (router tests) | matrix "recovery execute before delay" BLOCKED `219e5cc405797132337f64e80ebbb1d285c679cbd602fd52f4208c1ef08aa939` |
| Loosening admin changes are timelocked with guardian veto | `admin_hole_attack_rotate_propose_wait_execute_fails_after_guardian_veto` (router tests) | matrix "admin execute rotation before delay" BLOCKED `d751d552742cf26e84e511254bd4b7746753f2b22f8d82bdbddf4dbf3a865f60` |
| Headline route burns 1.00, mints 0.94, fee 0.06, one routeId through credit | `node scripts/judge.mjs` recorded-evidence recheck; `ops/test/invariants.test.mjs` recorded-evidence tests | matrix "route CCTP burn" PASS `8d3f818cfd1bed0742ab8eac4fd759bb120d5a5b3d2b4e01cd91f877dffb735a`; matrix "CCTP mint into vault" PASS `0xde4132ba9a96ce0d7b8179430d2c9cc238266b94bd718c2c1ca4300b0885a5bd` |
