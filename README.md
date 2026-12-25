# Scrub

[![CI](https://github.com/devshaydez/scrub/actions/workflows/ci.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/ci.yml) [![Security](https://github.com/devshaydez/scrub/actions/workflows/security.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/security.yml)

USDC can't leave the treasury unless every gate passes, with one named exception: timelocked recovery (below). Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

```sh
git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

A pass prints one `PASS` line per check and ends with `RESULT: all public-data checks passed.` Any failure prints `FAIL` and exits non-zero. Node 24 only, no keys, no funds, no environment variables.

To see every blocked attack without keys or funds:

    node cli/bin/scrub.js attack

This reads the recorded results from `deployments.json`; nothing is re-run on chain. The transaction behind each blocked row is linked in [docs/EVIDENCE.md](docs/EVIDENCE.md).

Run your own fresh route end to end, no keys or funds (throwaway account and keys, sandbox router, ZK proof, an over-cap route refused, then a real 1 USDC CCTP burn; headline evidence untouched):

    cd scripts && npm ci && cd ../circuits && npm ci && cd .. && node scripts/live-route.mjs

Or click it on the [evidence site mirror](https://scrub-live.vercel.app/) Developers screen: a prefunded, rate-limited demo sandbox refuses an over-cap transfer and routes 0.2 testnet USDC, with mint, credit and supply updating after the burn. Hosts without the demo backend show the recorded headline route, labeled as recorded.

Break it live, no keys: `node cli/bin/scrub.js break-it` creates a throwaway friendbot account and simulates one-signature, over-cap and stale/bad-signature requests against the deployed router. Simulations only; nothing is submitted and no funds move.

## Proof in 30 seconds

```text
Router (Stellar testnet):    CBJB4GHFWTAOXHVCQMIZIORBD62N4PZ4PALEUKRGVRSZHIK7P3J7SYMX
Quorum (Stellar testnet):    CBSRUN4M5F6Y7DZIFA2CQUCPQ5BOKLJVYJZRGSB5FZOZEFTMBJILDVQD
Attestor registry:           CDOQ6QTI23KXPJV3UUBPDQGADPW5IZD3NDURSBTPZUMOHS65DIYGKWJQ
Vault (Base Sepolia):        0x5eea9cB26482dFB25DE7815BcD9359f89A1e2f8C
Attest tx:  https://stellar.expert/explorer/testnet/tx/00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2
Route tx:   https://stellar.expert/explorer/testnet/tx/e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7
Mint tx:    https://sepolia.basescan.org/tx/0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5
Credit tx:  https://sepolia.basescan.org/tx/0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264
Supply tx:  https://sepolia.basescan.org/tx/0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6
Route ID:   0x82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02 (same ID for burn, mint, credit, supply)
```

The headline route ran **31 seconds from attest to supply** on testnet, one route ID through burn, mint, credit and Aave supply. Evidence site: https://devshaydez.github.io/scrub/dashboard/ and mirror https://scrub-live.vercel.app/. No wallet and nothing to install; the Verify screen re-checks the chain live from your browser.

## Happy path

```mermaid
flowchart LR
  A[2-of-3 attestors sign report] --> B[ZK reserves proof]
  B --> C[Peg + NAV quorum]
  C --> D[Treasurer signs route]
  D --> E[Policy cap + allowlists]
  E --> F[CCTP burn on Stellar]
  F --> G[Mint + credit on Base]
  G --> H[Aave supply]
```

Axelar and LayerZero audit-trail messages and yield detail sit lower, in [docs/MESSAGING_RAILS.md](docs/MESSAGING_RAILS.md) and [docs/DETAILS.md](docs/DETAILS.md); no tokens move over the messaging rails.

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
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied together by a Poseidon commitment, without revealing balances. Report epochs must strictly increase (`EpochReplay` #24) and the signed minimum reserve ratio has an on-chain floor of 10000 bps (`ReserveRatioTooLow` #25) | A signed report alone asks you to trust the numbers. A proof alone could be for a different report than the one approved |
| 2. USDC/USD peg gate + NAV valuation quorum | Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price within a deviation band, for funds whose reserves are BTC or other non-stablecoin assets | A depegged stablecoin, or a manipulated or stale reserve valuation, stops the route |
| 3. ML-DSA-65 authorization | A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry, rail); attestor signatures bind `min_ratio_bps` and the report epoch, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 4. Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check, and no instant or single-key withdraw: router USDC leaves through a gated route, or through timelocked recovery (admin proposes, 48-hour public delay, admin authorization plus treasurer ML-DSA-65 signature to execute, admin can cancel) | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

The peg gate is the primary price check because USDC is the asset leaving the treasury: Reflector and RedStone must both read fresh and inside 0.99 to 1.01, failing closed with `PegBroken` #19, while Circle CCTP redeems at par. The BTC/USD quorum is the NAV valuation check for funds holding non-stablecoin reserves: at least 2 of 3 oracles must agree with the valuation price the attestors sign, and disagreement blocks the route. Chainlink has no USDC/USD testnet feed, so it sits in the NAV quorum only.

## Evidence

| Scenario | Result | Evidence |
|---|---|---|
| Attest, 2-of-3 ML-DSA-65 plus Groth16 proof | PASS | [tx](https://stellar.expert/explorer/testnet/tx/00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2) |
| Burn 1 USDC on Stellar after every gate | PASS | [tx](https://stellar.expert/explorer/testnet/tx/e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7) |
| Mint 0.94 USDC into the vault | PASS | [tx](https://sepolia.basescan.org/tx/0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5) |
| Credit 0.94 USDC under the same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264) |
| Supply to Aave v3, same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6) |
| Reserves below liabilities | BLOCKED | No valid proof can be generated; circuit assertion fails at proving time, no tx exists |
| Replayed nonce | BLOCKED | `NonceUsed` #6, [failed tx](https://stellar.expert/explorer/testnet/tx/2fdac8dd0705154dda1e7ff2dd081c237e49b5bb33b00defda1afadb1a7d9c9c) |
| USDC depeg, 0.95 test reader | BLOCKED | `PegBroken` #19, [failed tx](https://stellar.expert/explorer/testnet/tx/eed63954a1996cf3cd9a0930db6be2494d1b07f59f2e348d59c22b4228e2ec38) |

Full 44-row matrix and 17-attack table: [docs/EVIDENCE.md](docs/EVIDENCE.md). Tests: 140 passing (35 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops), including seeded property/fuzz-style sweeps for recovery timing and circuit reserves; CI runs the same suites on every push and fails if the committed `dashboard/` differs from the `frontend/` source.

## Who it is for

A tokenized fund holding BTC-denominated reserves and issuing USDC shares, whose treasurer moves USDC from Stellar, where the fund issues and settles, to a Base yield venue. Today that move waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves.
Scrub makes the transfer itself pass the gates, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Any failure, no burn.
[RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs, with only about 0.1% (about $4.2M) used as DeFi collateral. [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026) put tokenized RWAs on Stellar at $4.10B at 30 Sep 2026. Different dates and counting methods, not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi.
RedStone's Proof of Reserve docs put the gap plainly: "Without onchain PoR, DeFi protocols accepting a tokenized asset as collateral are relying on periodic audit reports or issuer trust" ([RedStone PoR docs](https://docs.redstone.finance/docs/stage1-market-data/proof-of-reserve/)). Scrub is the enforcement side of that gap: the transfer itself refuses unless the proof, prices and approvals pass.
Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names; naming them describes the market, not interest. The fund pays per route or a basis-point fee. No trustless solvency claim, no customers or traction claimed.

## Limits

- Testnet only (Stellar testnet, Base Sepolia, Arbitrum Sepolia), small amounts, no mainnet readiness claimed.
- No audit.
- Trusted setup is hackathon-grade: three phase-2 contributions by non-independent contributors, not a production ceremony.
- Attestors are admin-registered; one operator could hold multiple attestor IDs, and the admin remains a trusted operator.
- Contracts self-extend TTL on use; an idle contract still needs a keepalive before its TTL lapses.
- Recovery is the named exception to the gate claim: admin proposes, 48-hour public timelock (`RecoveryTooEarly` #27 before it), execution needs admin authorization plus the treasurer ML-DSA-65 signature over the exact proposal, and admin can cancel before execution. No instant or single-key drain; production admin should be a multisig account. Recipient needs a USDC trustline. See [docs/LIMITS.md](docs/LIMITS.md).
- ML-DSA-65 signatures are post-quantum; the Groth16 BN254 proof is not, so no quantum-private claim.

Details: [docs/LIMITS.md](docs/LIMITS.md).

## Claim to test

| Claim | Where it is proven |
|---|---|
| Reserves proof bound to signed report, epoch cannot replay, ratio floor 100% | Router tests `replay_same_attestation_after_expiry_and_older_epoch_rejected`, `reserve_ratio_below_floor_rejected_before_proof`; circuit property sweep (12 seeded valid, 12 over-liability rejected) |
| One signature is not enough; bad signatures trap | `threshold_not_met_with_single_signer`, `duplicate_signer_rejected`; live `scrub break-it` |
| Over-cap route refused | Policy-first route checks; live `scrub break-it`; matrix row "amount over policy cap" |
| Recovery cannot drain instantly or with one key | `recovery_too_early_then_executes_after_delay_with_treasurer_sig`, `recovery_wrong_treasurer_signature_traps_after_delay`, `property_recovery_never_executes_before_delay` (64 seeded cases); live matrix rows propose / too-early / cancel |
| Verify distinguishes network failure from failed checks | CLI tests `fetchJson retries transient failures`, `fetchJson network failure is distinct NETWORK UNREACHABLE` (exit 2) |
| BTC ownership check shape (throwaway testnet, no customer) | `node scripts/btc-ownership.mjs` signs a message, verifies the key, checks balance on mempool.space testnet |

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
