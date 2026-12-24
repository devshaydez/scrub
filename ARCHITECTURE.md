# Scrub architecture

## Contracts

Stellar testnet (Soroban, soroban-sdk v30):

- `router` — the gatekeeper. Transaction 1 stores an attestation, transaction 2 routes. Policy limits, destination/vault allowlists, pause circuit breaker, nonce replay protection, strictly increasing report epochs (`EpochReplay` #24), an on-chain reserve-ratio floor of 10000 bps (`ReserveRatioTooLow` #25), distinct error per failed gate, and deliberately no admin withdraw.
- `quorum` — oracle reads. Valuation quorum: Reflector, RedStone and Chainlink on BTC/USD, 2-of-3 fresh and agreeing. Peg gate: Reflector and RedStone on USDC/USD, both fresh and inside 0.99 to 1.01, fail closed. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum, never counted as agreement. The live quorum is exactly the five readings above.
- `attestor-registry` — attestor ML-DSA-65 public keys with rotation and deactivation; registration requires a proof-of-possession signature. The router requires a 2-of-3 threshold of distinct active attestors signing the same report.
- `axelar-adapter`, `layerzero-adapter` — message dispatch through the real Axelar gateway and LayerZero EndpointV2.
- `mock-rails`, `spike` — test-only contracts kept in the repo; not deployed and not wired into the router. Non-CCTP rails revert `RailNotAllowed` #22.
- `test-peg-reader` — TEST ONLY configurable price reader used to prove the depeg gate on-chain; never wired into the production quorum.
- `common` — shared types, errors, message layouts (report binds `min_ratio_bps`, route binds `rail`), Groth16 BN254 verification (rejects infinity, off-curve G1 and IC points; G2 validation is whatever the pairing host function enforces, soroban-sdk 30 exposes no G2 check).

Base Sepolia / Arbitrum Sepolia (EVM):

- `ScrubVaultV2` — share accounting per route ID, commitment positions, Groth16 withdraw with nullifier, Aave v3 supply.
- `ScrubPositionVerifier` — real Groth16 position verifier.
- `ScrubAxelarReceiver` — Axelar executable; validates gateway approval, records executed route IDs.
- `ScrubLayerZeroReceiver` — LayerZero OApp receiver; records delivered GUIDs.

## Gate flow

Transaction 1, attest: 2-of-3 distinct active attestors sign the report (epoch, valuation price, Poseidon commitment, minimum coverage ratio) with ML-DSA-65; the router verifies each signature natively (CAP-87), rejects a replayed or older epoch (`EpochReplay` #24) and a minimum ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the Groth16 reserves proof public signals match the signed commitment, verifies the proof on-chain, and stores the attestation with an expiry. The epoch is consumed only on success.

Transaction 2, route: attestation fresh, nonce unused, request unexpired, treasurer ML-DSA-65 signature over the domain-separated route including the rail, rail must be 0 (CCTP), policy cap and allowlists, valuation quorum, peg gate, then the burn. Every gate decision emits an event. Splitting the flow keeps each transaction inside Soroban's 100M CPU budget (attest 38.4M with two attestor signatures, route 12.8M on the 24 Dec 2026 headline route). Contracts self-extend TTL on use; quorum limit changes are bounded on-chain (`LimitOutOfBounds` #23), emit events, and admin transfer is two-step.

Bad ML-DSA signatures trap in the host verifier; there is deliberately no error code for them, distinct from the numbered contract errors.

## Rails

Circle CCTP settles the USDC: burn on Stellar (domain 27), mint on Base Sepolia (domain 6) into the vault, forwarding hook so no destination gas is needed. Axelar and LayerZero are the messaging trail, CCTP is the settlement trail: Axelar GMP executes on the Base Sepolia receiver, LayerZero delivers to Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600; in production both trails land on the same chain once that library exists. No tokens move over Axelar or LayerZero.

## Trust boundaries

- Attestors (2-of-3 threshold): the proof shows stated balances cover liabilities; it does not prove balances are true on any chain. Threshold signing means one compromised or careless attestor cannot move funds alone. This is cryptographic enforcement of the existing audit/attestation workflow, not trustless solvency.
- Oracles: one stale, wrong or manipulated feed is outvoted on valuation; the peg gate fails closed if either USDC reader is stale or out of band.
- Treasurer: authorizes the exact route; nonce and expiry stop replay and parameter swaps.
- Stuck deposits: there is no admin or treasurer withdraw. USDC in the router can only leave through `route` after every gate passes; a paused, capped, evented admin recovery or a treasurer-signed recovery would still be a path where USDC leaves without the reserves proof, oracle checks and policy gates, so it would break the headline claim and add a single-key drain risk. The accepted cost is that USDC sent to the router is stuck if the gates can never pass again; fund only what is meant to be routed.
- Circle CCTP: USDC redemption at par is Circle's; the peg gate guards the market price before burning.
- Trusted setup: three phase-2 contributions by non-independent contributors (same operator/machine) on 21 Dec 2026, transcript in `docs/CEREMONY_TRANSCRIPT.md`, still hackathon-grade. Production plan, not done: a multi-party ceremony with independent contributors, public transcript, and verification keys regenerated and redeployed from that ceremony before any mainnet use.
- Test keys only, testnets only, no real funds.

## Data contract

`deployments.json` is the machine-readable record and the UI data contract: headlineRoute first, then contract IDs, wasm and EVM bytecode/runtime hashes, headline and evidence transaction hashes, oracle configuration and prices, gate labels, and the evidence matrix (41 rows: 17 PASS, 24 BLOCKED). `deployments.v1.json` records the previous deployment (tag `v1-final`). `STATUS.md` is the human record. `node cli/bin/scrub.js verify` re-checks the deployed router, route, vault and every recorded artifact hash against public RPC with no keys; `node scripts/check-links.mjs` audits docs against `deployments.json`.

## Toolchain (pinned)

Rust 1.100.1 (`rust-toolchain.toml`, wasm32v1-none, clippy, rustfmt), stellar-cli 30.1.0, Node 24 (`.nvmrc`), circom 2.2.3 (only for rebuilding circuits). CI runs format, clippy, contract/CLI/circuit/EVM tests, wasm build, and a fresh-clone verify on every push (`make test` runs the full suite locally).
