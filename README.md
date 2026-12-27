# Scrub

[![CI](https://github.com/devshaydez/scrub/actions/workflows/ci.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/ci.yml) [![Security](https://github.com/devshaydez/scrub/actions/workflows/security.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/security.yml)

USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain. The one named exception is timelocked recovery (below). Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

## Judge path

1. Verify: one command below, no keys.
2. Video: 95-second demo below.
3. Evidence: proof, matrix and hashes below.

## Reproduce it

One path, no keys or funds:

```sh
git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

A pass prints one `PASS` line per check and ends with `RESULT: all public-data checks passed.` Any failure prints `FAIL` and exits non-zero. Node 24 only, no environment variables.

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo. Watch the blocked transfer first (bad request caught before signing at 0:30, attack lab at 1:05), then the successful route. On-screen hashes are from an earlier deployment; current proof is below.

## Proof in 30 seconds

```text
Router (Stellar testnet):    CBX6MLM5UM2TBMU4IOYLPVJJ5JIESPT32MCHB535VAZQZT7YSH6AWLCM
Quorum (Stellar testnet):    CBUFLZJT5WOFXFVMEDN4WQVVNXIGNM224BJR6IBN7JYBTUSEGROAWBP3
Attestor registry:           CCMQGF42KLWQ2LD6VM25YZUYXO2JZAIUMYPC2PW7PBGIPUJ4NZWVXQS4
Vault (Base Sepolia):        0x6B39C858962D25B2F5d0310B8E17eE23855d9414
Attest tx:  https://stellar.expert/explorer/testnet/tx/3fe1c788b364e3feda8d4c2102a189bd3f36104ab7eaa5d53b3d0fd61214d7fe
Route tx:   https://stellar.expert/explorer/testnet/tx/be2da4c4d87241b511241e7527078a4c4ee9234959bf8b0aa458ea2451bc9a93
Mint tx:    https://sepolia.basescan.org/tx/0x70ca1926c8fbbb7eeab285c1ec3952a0bbe36341657c9ef3759d5d77668dd509
Credit tx:  https://sepolia.basescan.org/tx/0xf46fbfe16eb123be74758d1e1a4463ddda86338acbd75331eec4fc5ffb9492da
Supply tx:  https://sepolia.basescan.org/tx/0x052804ecf9dc4dcb4dcede8b183dcda8bcc08b440cb8be51c7bbe5afb2782cb8
Route ID:   0xdd782c362be313fb03b4f079be7de0de86048c4652931779c3b0e6bbffb5fdee (same ID for burn, mint, credit, supply)
```

The headline route ran **30 seconds from attest to supply** on testnet, one route ID through burn, mint, credit and Aave supply. Evidence site: https://devshaydez.github.io/scrub/dashboard/ and mirror https://scrub-live.vercel.app/. No wallet and nothing to install; the Verify screen re-checks the chain live from your browser.

## Happy path

```mermaid
flowchart LR
  A[2-of-3 attestors sign report] --> B[ZK reserves proof]
  B --> C[Peg + NAV quorum]
  C --> D[Treasurer signs route]
  D --> E[Policy cap + allowlists]
  E --> F[CCTP burn on Stellar]
  F --> G[Mint + credit on Base]
```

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
| Attest, 2-of-3 ML-DSA-65 plus Groth16 proof | PASS | [tx](https://stellar.expert/explorer/testnet/tx/3fe1c788b364e3feda8d4c2102a189bd3f36104ab7eaa5d53b3d0fd61214d7fe) |
| Burn 1 USDC on Stellar after every gate | PASS | [tx](https://stellar.expert/explorer/testnet/tx/be2da4c4d87241b511241e7527078a4c4ee9234959bf8b0aa458ea2451bc9a93) |
| Mint 0.94 USDC into the vault | PASS | [tx](https://sepolia.basescan.org/tx/0x70ca1926c8fbbb7eeab285c1ec3952a0bbe36341657c9ef3759d5d77668dd509) |
| Credit 0.94 USDC under the same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0xf46fbfe16eb123be74758d1e1a4463ddda86338acbd75331eec4fc5ffb9492da) |
| Supply to Aave v3, same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0x052804ecf9dc4dcb4dcede8b183dcda8bcc08b440cb8be51c7bbe5afb2782cb8) |
| Reserves below liabilities | BLOCKED | No valid proof can be generated; circuit assertion fails at proving time, no tx exists |
| Replayed nonce | BLOCKED | `NonceUsed` #6, [failed tx](https://stellar.expert/explorer/testnet/tx/0e4d3240b5baa2878822d78d668a2c262a021c8e202c78b95dc630d429a8e73b) |
| USDC depeg, 0.95 test reader | BLOCKED | `PegBroken` #19, [failed tx](https://stellar.expert/explorer/testnet/tx/29831a5aef43f3d8269340cd1966c16e4583b0ba71d29a03652d22301da4c2ca) |

Full 51-row matrix and 20-attack table: [docs/EVIDENCE.md](docs/EVIDENCE.md). Tests: 180 passing (73 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops), plus seeded property/fuzz-style sweeps counted separately for recovery timing and circuit reserves; CI runs the same suites on every push and fails if the committed `dashboard/` differs from the `frontend/` source.

## More ways to try it

To see every blocked attack without keys or funds:

    node cli/bin/scrub.js attack

This reads the recorded results from `deployments.json`; nothing is re-run on chain. The transaction behind each blocked row is linked in [docs/EVIDENCE.md](docs/EVIDENCE.md).

Run your own fresh route end to end, no keys or funds (throwaway account and keys, sandbox router, ZK proof, an over-cap route refused, then a real 1 USDC CCTP burn; headline evidence untouched):

    cd scripts && npm ci && cd ../circuits && npm ci && cd .. && node scripts/live-route.mjs

Or click it on the [evidence site mirror](https://scrub-live.vercel.app/) Developers screen: a prefunded, rate-limited demo sandbox refuses an over-cap transfer and routes 0.2 testnet USDC, with mint, credit and supply updating after the burn. Hosts without the demo backend show the recorded headline route, labeled as recorded.

Or click **Break it** on the Developers screen of the [evidence site](https://devshaydez.github.io/scrub/dashboard/) (mirror: https://scrub-live.vercel.app/): one button runs three real attacks against the prefunded demo sandbox, each submitting a failing testnet transaction and showing the blocked error with its explorer link: replaying an old report epoch (`EpochReplay` #24), forcing a USDC depeg through a clearly labeled 0.95 test peg reader (`PegBroken` #19), and under-collateralizing the reserves at a 99.99% ratio (`ReserveRatioTooLow` #25). The same screen's mainnet panel shows a recorded 2026-12-26 simulation read of the Reflector mainnet oracle (BTC and USDC, labeled recorded) next to a live mainnet ledger health check from your browser; nothing is signed, submitted or spent.

Break it from the CLI, no keys: `node cli/bin/scrub.js break-it` creates a throwaway friendbot account and simulates one-signature, over-cap and stale/bad-signature requests against the deployed router. Simulations only; nothing is submitted and no funds move.

## Who it is for

A tokenized fund holding BTC-denominated reserves and issuing USDC shares, whose treasurer moves USDC from Stellar, where the fund issues and settles, to a Base yield venue. Today that move waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves.
Scrub makes the transfer itself pass the gates, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Any failure, no burn.
[RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs, with only about 0.1% (about $4.2M) used as DeFi collateral. [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026) put tokenized RWAs on Stellar at $4.10B at 30 Sep 2026. Different dates and counting methods, not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi.
RedStone's Proof of Reserve docs put the gap plainly: "Without onchain PoR, DeFi protocols accepting a tokenized asset as collateral are relying on periodic audit reports or issuer trust" ([RedStone PoR docs](https://docs.redstone.finance/docs/stage1-market-data/proof-of-reserve/)). Scrub is the enforcement side of that gap: the transfer itself refuses unless the proof, prices and approvals pass.
Target market, short: tokenized funds issuing on Stellar (the Spiko and Franklin Templeton funds RedStone names are market examples) whose treasurers move USDC to a yield venue. Proposed pricing: 5 bps of the routed amount (0.05%, so $50 on a $100,000 route), charged per route.

## Security checks done

The security work is documented in [docs/AUDIT_PACKET.md](docs/AUDIT_PACKET.md), written for an independent auditor: invariants checked, adversarial, boundary, access-control and reentrancy analysis, and static and dependency analysis. What has actually been run:

- **180 tests passing** (73 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops), plus seeded property/fuzz-style sweeps counted separately: 64 router cases proving recovery never executes before its delay, 12 valid circuit cases prove and verify and 12 over-liability cases are rejected. CI runs the same suites on every push.
- **20 bad routes blocked live on testnet**, each by its named gate, in a 51-row evidence matrix (21 PASS, 30 BLOCKED) with a transaction hash per row: [docs/EVIDENCE.md](docs/EVIDENCE.md). `node cli/bin/scrub.js break-it` re-simulates one-signature, over-cap and stale/bad-signature requests against the deployed router, no keys needed.
- **Dependency and static audits in CI** (Security workflow, badge above): `npm audit` at high severity or above on production dependencies for cli, circuits, evm, frontend and scripts; RustSec `cargo audit` (two advisories ignored with documented reason, both only via the host/test side of soroban-sdk, not in the deployed wasm); CodeQL for JavaScript/TypeScript; `cargo fmt --check` and `cargo clippy -D warnings`.
- **Admin attack tested end to end:** propose a treasurer rotation, execute early and get blocked, guardian vetoes, execute after the veto and get blocked again, live on testnet and in contract tests (trust table below).

Internal security work is evidenced above, and the audit packet is prepared for an independent auditor; external audit is the mainnet gate.

## Scope and trust boundaries

- Core route proven live on Stellar and Base Sepolia testnets (Arbitrum Sepolia appears only in the optional LayerZero audit-trail extra), with a recorded mainnet oracle read (2026-12-26, BTC 48909.26, USDC 0.99982, ledger 66194955); mainnet deployment follows the external audit.
- Three phase-2 trusted-setup contributions with published transcript and pinned verification-key hashes; an independent multi-party ceremony is the production step. Registry rotation is timelocked with guardian veto.
- Recovery is named exception: 48-hour timelock, admin plus treasurer signature, no instant/single-key drain. Idle contracts need TTL keepalive. Groth16 is not post-quantum; ML-DSA-65 signatures are.

Full detail: [docs/LIMITS.md](docs/LIMITS.md).

## Who can change what

Admin is a 2-of-2 Stellar multisig account (two keys, threshold 2). The guardian is a separate account whose only power is vetoing pending loosening changes. Loosening means anything that widens what can move or who can approve it; tightening is always instant.

| Change | Who | Delay | Veto |
|---|---|---|---|
| Pause, lower cap/fee, remove destination/vault, deactivate attestor, tighten oracle/peg limits (or restore up to deploy baseline) | Admin multisig | Instant | n/a |
| Treasurer rotation | Admin proposes with the new treasurer's proof-of-possession signature, admin executes | 48 hours | Guardian |
| Add attestor, rotate attestor key | Admin proposes, admin executes; adding an existing attestor_id is rejected (`AttestorExists` #31), never an overwrite | 48 hours | Guardian |
| Cap/fee raise above deploy baseline, new destination, new vault | Admin proposes, admin executes | 48 hours | Guardian |
| Widen oracle staleness/deviation or peg band beyond deploy baseline | Admin proposes, admin executes | 48 hours | Guardian |
| Admin rotation | Admin proposes, timelock executes into a pending admin, new admin calls `accept_admin` to take over (two-step, router/quorum/registry) | 48 hours | Guardian |
| Guardian rotation | Admin proposes, admin executes | 48 hours | Guardian |
| Recovery withdraw | Admin proposes, admin + treasurer signature executes | 48 hours | Admin cancel; treasurer can withhold signature |
| Route USDC | Treasurer signature plus every gate | No admin path | Any gate failure blocks |

Initial attestors, destination and vault are fixed in the contract constructors, so there is no instant setup window after deploy. Live proof: a proposed treasurer rotation was blocked early (`AdminChangeTooEarly` #29), vetoed by the guardian, and execution after the veto failed (`AdminChangeNotFound` #28); an instant cap raise above baseline is refused (`AdminChangeTimelocked` #30). Rows in [docs/EVIDENCE.md](docs/EVIDENCE.md).

What the ZK proof does and does not prove, plainly: it proves the privately supplied reserve balances cover the liabilities at the signed ratio, for the exact report the attestors signed, without revealing balances. It does not prove those assets exist. Existence still rests on the attestors who sign the report; the proof stops them signing one report and proving another, and the epoch and ratio floor stop stale or weak reports.

## Claim to test

| Claim | Where it is proven |
|---|---|
| Reserves proof bound to signed report, epoch cannot replay, ratio floor 100% | Router tests `replay_same_attestation_after_expiry_and_older_epoch_rejected`, `reserve_ratio_below_floor_rejected_before_proof`; circuit property sweep (12 seeded valid, 12 over-liability rejected) |
| One signature is not enough; bad signatures trap | `threshold_not_met_with_single_signer`, `duplicate_signer_rejected`; live `scrub break-it` |
| Over-cap route refused | Policy-first route checks; live `scrub break-it`; matrix row "amount over policy cap" |
| Attestation total cap proved and enforced across split routes | Circuit test `max_total_amount above liabilities fails to prove`; router test `attestation_total_cap_blocks_split_routes`; matrix row "amount over attestation total cap" (`AttestationCapExceeded` #32) |
| New epoch revokes the old attestation | Router test `new_epoch_revokes_old_attestation`; matrix row "route on revoked old epoch" (`AttestationRevoked` #33) |
| Signatures bound to network and router | Router tests `report_signature_for_other_router_traps`, `report_signature_for_other_network_traps`, `route_signature_for_other_router_traps`; matrix row "report signature for other router" |
| Burn tx matches routeId before credit | Demo backend `burnMatchesRoute` check before credit, headline script guard, `scrub verify` burn-return check; mismatched pair refused in `scripts/test-demo-api.mjs` |
| Stolen admin cannot rotate treasurer and execute | Router test `admin_hole_attack_rotate_propose_wait_execute_fails_after_guardian_veto`; live matrix rows admin propose / too-early / guardian veto / execute-after-veto |
| Recovery cannot drain instantly or with one key | `recovery_too_early_then_executes_after_delay_with_treasurer_sig`, `recovery_wrong_treasurer_signature_traps_after_delay`, `property_recovery_never_executes_before_delay` (64 seeded cases); live matrix rows propose / too-early / cancel |
| Verify distinguishes network failure from failed checks | CLI tests `fetchJson retries transient failures`, `fetchJson network failure is distinct NETWORK UNREACHABLE` (exit 2) |
| BTC ownership check shape (throwaway testnet key) | `node scripts/btc-ownership.mjs` signs a message, verifies the key, checks balance on mempool.space testnet |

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

[EVIDENCE.md](docs/EVIDENCE.md) full matrix, attack table, timing, contract links. [LIMITS.md](docs/LIMITS.md) scope and trust boundaries. Optional background extras, not part of the core product or settlement claim: [MESSAGING_RAILS.md](docs/MESSAGING_RAILS.md) Axelar and LayerZero audit-trail messages (LayerZero delivery on Arbitrum Sepolia), with no tokens moving over the messaging rails; [DETAILS.md](docs/DETAILS.md) environment variables, fees and yield detail. [PRODUCT.md](docs/PRODUCT.md), [AUDIT_PACKET.md](docs/AUDIT_PACKET.md), [CEREMONY_TRANSCRIPT.md](docs/CEREMONY_TRANSCRIPT.md), [PAUSE_RUNBOOK.md](docs/PAUSE_RUNBOOK.md), [PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md). [ARCHITECTURE.md](ARCHITECTURE.md) contracts, gate flow, trust boundaries. [STATUS.md](STATUS.md) full status record.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, test-peg-reader (test only), common; mock-rails and spike remain for tests and are not deployed.
- `circuits/` Circom reserves and position circuits, setup, proof helpers. `cli/` keygen, verify, attack. `ops/` signer service, audit packet, indexer snapshot reader, alert checks, ceremony tooling.
- `frontend/` evidence site source (Vite + React); `dashboard/` committed production build served by GitHub Pages. `evm/` ScrubVaultV2, position verifier, receivers. `scripts/` deploy, demo, attack, link audit.
- `deployments.json` machine-readable headline route, contracts, hashes and evidence matrix. `deployments.v1.json` earlier deployment record from the same hackathon window (tag `v1-final`).

MIT licensed, see [LICENSE](LICENSE), except the snarkjs-generated Solidity verifiers (for example `evm/contracts/ScrubPositionVerifier.sol`), which retain their GPL-3.0 headers. Hackathon window: every commit in this repository (first commit 18 Dec 2026) and the `v1-final` deployment fall inside the Stellar Hacks: Full Orbit window, 14 to 29 Dec 2026 (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
