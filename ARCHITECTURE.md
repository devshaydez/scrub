# Scrub architecture

## Contracts

Stellar testnet (Soroban, soroban-sdk v30):

- `router` — the gatekeeper. Transaction 1 stores an attestation, transaction 2 routes. Policy limits, destination/vault allowlists, pause circuit breaker, nonce replay protection, distinct error per failed gate.
- `quorum` — oracle reads. Valuation quorum: Reflector, RedStone and Chainlink on BTC/USD, 2-of-3 fresh and agreeing. Peg gate: Reflector and RedStone on USDC/USD, both fresh and inside 0.99 to 1.01, fail closed. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum, never counted as agreement. The live quorum is exactly the five readings above.
- `attestor-registry` — attestor ML-DSA-65 public keys with rotation and deactivation. The router requires a 2-of-3 threshold of distinct active attestors signing the same report.
- `axelar-adapter`, `layerzero-adapter` — message dispatch through the real Axelar gateway and LayerZero EndpointV2.
- `mock-rails` — local rail-selection stub for tests; moves no funds.
- `test-peg-reader` — TEST ONLY configurable price reader used to prove the depeg gate on-chain; never wired into the production quorum.
- `spike` — ML-DSA-65 and BN254 host-function proof.
- `common` — shared types, errors, message layouts, Groth16 BN254 verification (rejects infinity and off-curve points).

Base Sepolia / Arbitrum Sepolia (EVM):

- `ScrubVaultV2` — share accounting per route ID, commitment positions, Groth16 withdraw with nullifier, Aave v3 supply.
- `ScrubPositionVerifier` — real Groth16 position verifier.
- `ScrubAxelarReceiver` — Axelar executable; validates gateway approval, records executed route IDs.
- `ScrubLayerZeroReceiver` — LayerZero OApp receiver; records delivered GUIDs.

## Gate flow

Transaction 1, attest: 2-of-3 distinct active attestors sign the report (epoch, valuation price, Poseidon commitment, minimum coverage ratio) with ML-DSA-65; the router verifies each signature natively (CAP-87), checks the Groth16 reserves proof public signals match the signed commitment, verifies the proof on-chain, and stores the attestation with an expiry.

Transaction 2, route: attestation fresh, nonce unused, request unexpired, treasurer ML-DSA-65 signature over the domain-separated route, policy cap and allowlists, valuation quorum, peg gate, then the rail. Every gate decision emits an event. Splitting the flow keeps each transaction inside Soroban's 100M CPU budget (attest about 38M with two attestor signatures, route about 13M).

Bad ML-DSA signatures trap in the host verifier; there is deliberately no error code for them, distinct from the numbered contract errors.

## Rails

Circle CCTP settles the USDC: burn on Stellar (domain 27), mint on Base Sepolia (domain 6) into the vault, forwarding hook so no destination gas is needed. Axelar and LayerZero are the messaging trail, CCTP is the settlement trail: Axelar GMP executes on the Base Sepolia receiver, LayerZero delivers to Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600; in production both trails land on the same chain once that library exists. No tokens move over Axelar or LayerZero.

## Trust boundaries

- Attestors (2-of-3 threshold): the proof shows stated balances cover liabilities; it does not prove balances are true on any chain. Threshold signing means one compromised or careless attestor cannot move funds alone. This is cryptographic enforcement of the existing audit/attestation workflow, not trustless solvency.
- Oracles: one stale, wrong or manipulated feed is outvoted on valuation; the peg gate fails closed if either USDC reader is stale or out of band.
- Treasurer: authorizes the exact route; nonce and expiry stop replay and parameter swaps.
- Circle CCTP: USDC redemption at par is Circle's; the peg gate guards the market price before burning.
- Trusted setup: the Groth16 setup is a single-contribution hackathon-grade ceremony, disclosed in `circuits/README.md`. Production plan, not done: a multi-party ceremony with independent contributors, public transcript, and verification keys regenerated and redeployed from that ceremony before any mainnet use.
- Test keys only, testnets only, no real funds.

## Data contract

`deployments.json` is the machine-readable record and the UI data contract: contract IDs, headline and evidence transaction hashes (some early historical hashes are STATUS-only), oracle configuration, gate labels, the evidence matrix (pass and blocked rows with hashes), and previous contract generations. `STATUS.md` is the human record. `node cli/bin/scrub.js verify` re-checks the deployed router and route against public RPC with no keys; `node scripts/check-links.mjs` audits docs against `deployments.json`.

## Toolchain (pinned)

Rust 1.100.1 (`rust-toolchain.toml`, wasm32v1-none, clippy, rustfmt), stellar-cli 30.1.0, Node 24 (`.nvmrc`), circom 2.2.3 (only for rebuilding circuits). CI runs format, clippy, contract/CLI/circuit/EVM tests, wasm build, and a fresh-clone verify on every push (`make test` runs the full suite locally).
