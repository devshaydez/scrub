# Scrub

USDC can't leave the treasury unless every gate passes. Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

```sh
git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

A pass prints one `PASS` line per check and ends with `RESULT: all public-data checks passed.` Any failure prints `FAIL` and exits non-zero. Node 24 only, no keys, no funds, no environment variables.

To see every blocked attack without keys or funds:

    node cli/bin/scrub.js attack

This reads the recorded results from `deployments.json`; nothing is re-run on chain. The transaction behind each blocked row is linked in [docs/EVIDENCE.md](docs/EVIDENCE.md).

## Proof in 30 seconds

```text
Router (Stellar testnet):    CAIWA2IYY2AWTIOMT4Y54HU7P2LFLXCSG36T477J2FLXFYNTF445SXI5
Quorum (Stellar testnet):    CAPFFNYHAYEOA5IEVXD5UKU3XUXC4OCL33SAN6BVDA5PXEQ5KKC5XBS3
Attestor registry:           CCUE2D5NXPIZRNYFPFKTO37JMPBSKPY3ULJ5XBA3USY7XFK2XVZELWNX
Vault (Base Sepolia):        0xb05e1ea9C1a92bfB4CB1b5255A09A16036A8043A
Attest tx:  https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1
Route tx:   https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6
Mint tx:    https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9
Credit tx:  https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6
Supply tx:  https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3
Route ID:   0x3b5f394f8902bc6ce6e8793e2c3496b09eb6c270d8e530967541629919762cca (same ID for burn, mint, credit, supply)
```

The headline route ran **29 seconds from attest to supply** on testnet, one route ID through burn, mint, credit and Aave supply. Evidence site: https://devshaydez.github.io/scrub/dashboard/ and mirror https://scrub-live.vercel.app/. No wallet and nothing to install; the Verify screen re-checks the chain live from your browser.

## Built on this year's Stellar upgrades

- **Post-quantum signatures:** native ML-DSA-65 verification in Soroban (CAP-87, Protocol 30 "Bell"), mainnet activated 23 Nov 2026.
- **ZK proofs:** BN254 host functions for on-chain Groth16 verification (CAP-74, Protocol 25 "X-Ray"), mainnet 22 Jan 2026.
- **Cross-chain USDC:** Circle CCTP on Stellar, mainnet support added May 2026 ([Circle release notes](https://developers.circle.com/release-notes/cctp-2026)).
- **Oracles:** Reflector, RedStone and Chainlink readings in the quorum.

Dates: [Stellar software versions](https://developers.stellar.org/docs/networks/software-versions).

## The four gates

A transfer moves only if all four pass, in two transactions. Each gate closes a hole the others leave open.

| Gate | What must be true | Hole it closes |
|---|---|---|
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied together by a Poseidon commitment, without revealing balances | A signed report alone asks you to trust the numbers. A proof alone could be for a different report than the one approved |
| 2. USDC/USD peg gate + NAV valuation quorum | Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price within a deviation band, for funds whose reserves are BTC or other non-stablecoin assets | A depegged stablecoin, or a manipulated or stale reserve valuation, stops the route |
| 3. ML-DSA-65 authorization | A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry, rail); attestor signatures bind `min_ratio_bps`, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 4. Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

The peg gate is the primary price check because USDC is the asset leaving the treasury: Reflector and RedStone must both read fresh and inside 0.99 to 1.01, failing closed with `PegBroken` #19, while Circle CCTP redeems at par. The BTC/USD quorum is the NAV valuation check for funds holding non-stablecoin reserves: at least 2 of 3 oracles must agree with the valuation price the attestors sign, and disagreement blocks the route. Chainlink has no USDC/USD testnet feed, so it sits in the NAV quorum only.

## Evidence

| Scenario | Result | Evidence |
|---|---|---|
| Attest, 2-of-3 ML-DSA-65 plus Groth16 proof | PASS | [tx](https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1) |
| Burn 1 USDC on Stellar after every gate | PASS | [tx](https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6) |
| Mint 0.94 USDC into the vault | PASS | [tx](https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9) |
| Credit 0.94 USDC under the same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6) |
| Supply to Aave v3, same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3) |
| Reserves below liabilities | BLOCKED | No valid proof can be generated; circuit assertion fails at proving time, no tx exists |
| Replayed nonce | BLOCKED | `NonceUsed` #6, [failed tx](https://stellar.expert/explorer/testnet/tx/ea8f665451bdf03d4722da47edbf0fce81bfb04a7b9af1a48c97f22f1ff4151b) |
| USDC depeg, 0.95 test reader | BLOCKED | `PegBroken` #19, [failed tx](https://stellar.expert/explorer/testnet/tx/33b7ec4cf687096609c42ccfe1857d219c5f2c3f7b1030eac4a00e5f325bf3dd) |

Full 39-row matrix and 15-attack table: [docs/EVIDENCE.md](docs/EVIDENCE.md). Tests: 125 passing (25 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops); CI runs the same suites on every push and fails if the committed `dashboard/` differs from the `frontend/` source.

## Who it is for

A tokenized fund holding BTC-denominated reserves and issuing USDC shares, whose treasurer moves USDC from Stellar, where the fund issues and settles, to a Base yield venue. Today that move waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves.
Scrub makes the transfer itself pass the gates, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Any failure, no burn.
[RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs, with only about 0.1% (about $4.2M) used as DeFi collateral. [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026) put tokenized RWAs on Stellar at $4.10B at 30 Sep 2026. Different dates and counting methods, not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi.
Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names; naming them describes the market, not interest. The fund pays per route or a basis-point fee. No trustless solvency claim, no customers or traction claimed.

## Limits

- Testnet only (Stellar testnet, Base Sepolia, Arbitrum Sepolia), small amounts, no mainnet readiness claimed.
- No audit.
- Trusted setup is hackathon-grade: three phase-2 contributions by non-independent contributors, not a production ceremony.
- Attestors are admin-registered; one operator could hold multiple attestor IDs, and the admin remains a trusted operator.
- Contracts self-extend TTL on use; an idle contract still needs a keepalive before its TTL lapses.
- ML-DSA-65 signatures are post-quantum; the Groth16 BN254 proof is not, so no quantum-private claim.

Details: [docs/LIMITS.md](docs/LIMITS.md).

## How to run

Judge path: the one command at the top, Node 24 only. Full rebuild prerequisites, pinned: Node 24, Rust 1.100.1 (`rust-toolchain.toml`, wasm32v1-none), stellar-cli 30.1.0, circom 2.2.3 (circuits only), Foundry (EVM work only). Proving keys and witness wasm are committed as real binaries, no decode step. Environment variables: [docs/DETAILS.md](docs/DETAILS.md); none needed for the judge path.

```sh
cd cli && npm ci && cd ../circuits && npm ci && cd ../evm && npm ci && cd ../scripts && npm ci && cd ..
make circuits && make build && make test
make deploy-testnet  # fresh testnet deploy, rewrites deployments.json
make demo            # proven route path (scripts/demo.mjs route-cctp)
make attack          # every bad route must be blocked by its named gate
make dashboard       # http://localhost:4173/scrub/dashboard/
cd frontend && npm ci && npm run dev  # evidence site, http://localhost:5173/scrub/dashboard/
```

## Docs

[EVIDENCE.md](docs/EVIDENCE.md) full matrix, attack table, timing, contract links. [LIMITS.md](docs/LIMITS.md) scope and known limits. [MESSAGING_RAILS.md](docs/MESSAGING_RAILS.md) Axelar and LayerZero audit trail. [DETAILS.md](docs/DETAILS.md) environment variables, fees, yield. [PRODUCT.md](docs/PRODUCT.md), [AUDIT_PACKET.md](docs/AUDIT_PACKET.md), [CEREMONY_TRANSCRIPT.md](docs/CEREMONY_TRANSCRIPT.md), [PAUSE_RUNBOOK.md](docs/PAUSE_RUNBOOK.md), [PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md). [ARCHITECTURE.md](ARCHITECTURE.md) contracts, gate flow, trust boundaries. [STATUS.md](STATUS.md) full status record.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, test-peg-reader (test only), common; mock-rails and spike remain for tests and are not deployed.
- `circuits/` Circom reserves and position circuits, setup, proof helpers. `cli/` keygen, verify, attack. `ops/` signer service, audit packet, indexer snapshot reader, alert checks, ceremony tooling.
- `frontend/` evidence site source (Vite + React); `dashboard/` committed production build served by GitHub Pages. `evm/` ScrubVaultV2, position verifier, receivers. `scripts/` deploy, demo, attack, link audit.
- `deployments.json` machine-readable headline route, contracts, hashes and evidence matrix. `deployments.v1.json` previous deployment record (tag `v1-final`).

MIT licensed, see [LICENSE](LICENSE). Created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
