# Audit packet (prepared, no audit claimed)

For an independent auditor; Scrub has not been audited and does not claim
otherwise.

- Evidence: `node ops/audit-packet.mjs` (JSON) or `--csv`; headline route,
  hashes, verifier command, recorded limits.
- Verify: `node cli/bin/scrub.js verify`, `node scripts/check-links.mjs`,
  `make test`.
- Trusted setup: current Groth16 setup is single-contribution,
  hackathon-grade, disclosed in the README. `node ops/ceremony.mjs` runs
  local multi-contributor ceremony tooling with a hash-chain transcript and
  pinned verification-key hashes; contributors are not independent, so it
  is tooling proof, not a production ceremony.
- Known limits needing redeploy are listed in the README (signature
  binding, admin-trust attestors, unbounded admin quorum changes, TTL,
  G2/IC checks).
- Deployment changelog: previous contracts in `deployments.json`
  (`previousContracts`, legacy fields labeled).
