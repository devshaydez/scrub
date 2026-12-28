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
- Tests: 181 passing (74 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops); property sweeps counted separately.

## Known limits for the auditor

Initial attestors fixed in the registry constructor (one operator could
hold multiple attestor IDs), admin is a 2-of-2 multisig with timelocked
loosening changes and guardian veto though one operator holds the keys on
testnet, privately supplied balances do not prove assets exist
so trust rests on attestors, trusted setup per the transcript above, G2
validation only as far as the pairing host function enforces; external
audit is the mainnet gate.
Full list in [LIMITS.md](LIMITS.md).
