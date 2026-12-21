# Production roadmap

What stands between the testnet build and a real treasury pilot, ordered by
what blocks real funds first. Working testnet versions of most items now exist in `ops/` and the
dashboard, labeled as testnet; production hardening (independent
ceremony contributors, external audit, SSO, KMS/HSM) remains roadmap.

## P0 — before any real funds

1. **Real signer console, not scripts.** Separate roles (treasurer, attestor
   operator, auditor/viewer), wallet/hardware/KMS signing for the ML-DSA-65
   route authorization, key rotation and recovery, and a pre-sign receipt
   showing amount, destination, vault, nonce, expiry, remaining cap, oracle
   age and gate results. Signing keys never live in browser storage.
2. **Trusted setup and audit ceremony.** The current Groth16 setup had
   three phase-2 contributions by non-independent contributors (same
   operator/machine, `docs/CEREMONY_TRANSCRIPT.md`) and is disclosed as
   hackathon-grade. Production needs a
   multi-party ceremony with a published transcript, pinned verification-key
   hashes, and an independent audit. The Verify screen should let an auditor
   check those artifacts, plus a versioned deployment changelog (`deployments.v1.json` records the
   previous deployment; wasm/EVM hashes in `deployments.json` are already
   re-checked by `scrub verify`).
3. **Guardrails change management.** Changing caps, allowlists, thresholds,
   expiry windows, pause state or rails goes simulate, diff, execute
   (two-person rule or timelock), verify on-chain. Add an emergency-pause
   runbook and a post-change confirmation screen.
4. **Verified live data layer.** Replace the `deployments.json` snapshot with
   an indexer over Stellar and Base events (block height, freshness, reorg
   handling, signed status snapshots). Show "data as of block X" everywhere.

## P1 — pilot-grade experience

5. **Route lifecycle and recovery.** One explicit state machine: requested,
   signed, burned, CCTP pending, minted, credited, supplied. Pull Circle
   Iris attestation status, allow safe resume from any stuck step, and make
   destination/vault binding structural so a mint cannot land in a
   placeholder address. The dashboard now shows this state machine for the
   recorded headline route; live resume is roadmap.
6. **Plain-English error registry.** Every contract error mapped to a human
   message and next action from one source shared by contracts, CLI and UI
   (`errors.json` in the repo root; the CLI and dashboard consume it). Raw
   codes stay behind "Technical detail". Preflight simulation before signing
   is roadmap.
7. **Fee and yield transparency.** Break down burn, CCTP fee, mint, gas
   payer, Aave supply and net yield; show vault liquidity versus supplied
   assets and explain withdrawal proofs, cooldowns and worst-case exit time.
   The headline-route breakdown is in the README and dashboard; live
   per-route quoting is roadmap.
8. **Alerting and status page.** Monitor attestor liveness/threshold, oracle
   freshness versus staleness bounds, peg band, vault backing, cap
   utilisation, Aave failures and stuck CCTP messages. Slack/PagerDuty
   webhooks and a public status page with incident history.
9. **Audit/compliance artifact.** Shareable read-only evidence packet: route
   receipt with tx hashes and verifier command, reserve/liveness history,
   monthly statement, CSV/JSON export. `scripts/audit-packet.mjs` exports the
   recorded route today; org/tenant profiles and SSO/role-based access are
   roadmap.

## P2 — scale and polish

- **Withdrawals:** dedicated flow with position proof, nullifier protection,
  queue/time-to-settle and liquidity warnings.
- **Launch:** add the DoraHacks link only once the submission exists; Terms,
  Privacy and design-partner case studies only when real ones are signed.
