# Scrub

[![CI](https://github.com/devshaydez/scrub/actions/workflows/ci.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/ci.yml) [![Security](https://github.com/devshaydez/scrub/actions/workflows/security.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/security.yml)

USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain. The one named exception is timelocked recovery (below). Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

## Reproduce it

One path, no keys or funds:

```sh
git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

A pass prints one `PASS` line per check and ends with `RESULT: all public-data checks passed.` Any failure prints `FAIL` and exits non-zero. Node 24 only, no environment variables.

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo. Watch the blocked transfer first (bad request caught before signing at 0:30, attack lab at 1:05), then the successful route. On-screen hashes are from an earlier deployment; current proof is below.

## Proof in 30 seconds

```text
Router (Stellar testnet):    CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK
Quorum (Stellar testnet):    CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB
Attestor registry:           CBOMOH4YCNRF7AP3KQA2UKLWED46PEXTACPVE4ANNLR4SALRQWJEHY6P
Vault (Base Sepolia):        0x10Fd739A14c8da5F6beA760cB46Eb5F7C2a06ce7
Attest tx:  https://stellar.expert/explorer/testnet/tx/8797651d5000cbd00e9a5d5a3ed66640228e1173e14b629cfa543cf932946677
Route tx:   https://stellar.expert/explorer/testnet/tx/7e2f490bfb98f87fe704aab2a9f38a3a04448b7ba6a862c00fe88d1299efe38d
Mint tx:    https://sepolia.basescan.org/tx/0x1f26d759deec8b36edb6b6adee34ad25ecccdf7d54a1aae317730504605e31f8
Credit tx:  https://sepolia.basescan.org/tx/0xc48de122b818611d68af844b23d5ea8ddda3769f82e1cd91496a59f9556b85af
Supply tx:  https://sepolia.basescan.org/tx/0x77cc60076c77d457ac37b6c87c32c76f8da6ac0c39fb360cc8e52e08f35025ba
Route ID:   0x82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02 (same ID for burn, mint, credit, supply)
```

The headline route ran **33 seconds from attest to supply** on testnet, one route ID through burn, mint, credit and Aave supply. Evidence site: https://devshaydez.github.io/scrub/dashboard/ and mirror https://scrub-live.vercel.app/. No wallet and nothing to install; the Verify screen re-checks the chain live from your browser.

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
| Attest, 2-of-3 ML-DSA-65 plus Groth16 proof | PASS | [tx](https://stellar.expert/explorer/testnet/tx/8797651d5000cbd00e9a5d5a3ed66640228e1173e14b629cfa543cf932946677) |
| Burn 1 USDC on Stellar after every gate | PASS | [tx](https://stellar.expert/explorer/testnet/tx/7e2f490bfb98f87fe704aab2a9f38a3a04448b7ba6a862c00fe88d1299efe38d) |
| Mint 0.94 USDC into the vault | PASS | [tx](https://sepolia.basescan.org/tx/0x1f26d759deec8b36edb6b6adee34ad25ecccdf7d54a1aae317730504605e31f8) |
| Credit 0.94 USDC under the same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0xc48de122b818611d68af844b23d5ea8ddda3769f82e1cd91496a59f9556b85af) |
| Supply to Aave v3, same route ID | PASS | [tx](https://sepolia.basescan.org/tx/0x77cc60076c77d457ac37b6c87c32c76f8da6ac0c39fb360cc8e52e08f35025ba) |
| Reserves below liabilities | BLOCKED | No valid proof can be generated; circuit assertion fails at proving time, no tx exists |
| Replayed nonce | BLOCKED | `NonceUsed` #6, [failed tx](https://stellar.expert/explorer/testnet/tx/1621ca0b063db9a4df7d5e555a72978120a46e457fbacbbc00a4119cdf6856ba) |
| USDC depeg, 0.95 test reader | BLOCKED | `PegBroken` #19, [failed tx](https://stellar.expert/explorer/testnet/tx/911c14aacd81c40b7b73f2e0498bc72fe1050555d76e00fb633148960d524a96) |

Full 48-row matrix and 17-attack table: [docs/EVIDENCE.md](docs/EVIDENCE.md). Tests: 163 passing (58 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops), including seeded property/fuzz-style sweeps for recovery timing and circuit reserves; CI runs the same suites on every push and fails if the committed `dashboard/` differs from the `frontend/` source.

## More ways to try it

To see every blocked attack without keys or funds:

    node cli/bin/scrub.js attack

This reads the recorded results from `deployments.json`; nothing is re-run on chain. The transaction behind each blocked row is linked in [docs/EVIDENCE.md](docs/EVIDENCE.md).

Run your own fresh route end to end, no keys or funds (throwaway account and keys, sandbox router, ZK proof, an over-cap route refused, then a real 1 USDC CCTP burn; headline evidence untouched):

    cd scripts && npm ci && cd ../circuits && npm ci && cd .. && node scripts/live-route.mjs

Or click it on the [evidence site mirror](https://scrub-live.vercel.app/) Developers screen: a prefunded, rate-limited demo sandbox refuses an over-cap transfer and routes 0.2 testnet USDC, with mint, credit and supply updating after the burn. Hosts without the demo backend show the recorded headline route, labeled as recorded.

Or click **Break it** on the Developers screen of the [evidence site](https://devshaydez.github.io/scrub/dashboard/) (mirror: https://scrub-live.vercel.app/): one button runs three real attacks against the prefunded demo sandbox, each submitting a failing testnet transaction and showing the blocked error with its explorer link: replaying an old report epoch (`EpochReplay` #24), forcing a USDC depeg through a clearly labeled 0.95 test peg reader (`PegBroken` #19), and under-collateralizing the reserves at a 99.99% ratio (`ReserveRatioTooLow` #25). The same screen's mainnet panel shows a recorded 2026-12-25 simulation read of the Reflector mainnet oracle (BTC and USDC, labeled recorded) next to a live mainnet ledger health check from your browser; nothing is signed, submitted or spent, and Scrub is not deployed on mainnet.

Break it from the CLI, no keys: `node cli/bin/scrub.js break-it` creates a throwaway friendbot account and simulates one-signature, over-cap and stale/bad-signature requests against the deployed router. Simulations only; nothing is submitted and no funds move.

## Who it is for

A tokenized fund holding BTC-denominated reserves and issuing USDC shares, whose treasurer moves USDC from Stellar, where the fund issues and settles, to a Base yield venue. Today that move waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves.
Scrub makes the transfer itself pass the gates, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Any failure, no burn.
[RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs, with only about 0.1% (about $4.2M) used as DeFi collateral. [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026) put tokenized RWAs on Stellar at $4.10B at 30 Sep 2026. Different dates and counting methods, not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi.
RedStone's Proof of Reserve docs put the gap plainly: "Without onchain PoR, DeFi protocols accepting a tokenized asset as collateral are relying on periodic audit reports or issuer trust" ([RedStone PoR docs](https://docs.redstone.finance/docs/stage1-market-data/proof-of-reserve/)). Scrub is the enforcement side of that gap: the transfer itself refuses unless the proof, prices and approvals pass.
Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names; naming them describes the market. The fund pays per route or a basis-point fee.

## Security checks done

The security work is documented in [docs/AUDIT_PACKET.md](docs/AUDIT_PACKET.md), written for an independent auditor: invariants checked, adversarial, boundary, access-control and reentrancy analysis, and static and dependency analysis. What has actually been run:

- **163 tests passing** (58 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops), including seeded property/fuzz-style sweeps: 64 router cases proving recovery never executes before its delay, 12 valid circuit cases prove and verify and 12 over-liability cases are rejected. CI runs the same suites on every push.
- **17 bad routes blocked live on testnet**, each by its named gate, in a 48-row evidence matrix (21 PASS, 27 BLOCKED) with a transaction hash per row: [docs/EVIDENCE.md](docs/EVIDENCE.md). `node cli/bin/scrub.js break-it` re-simulates one-signature, over-cap and stale/bad-signature requests against the deployed router, no keys needed.
- **Dependency and static audits in CI** (Security workflow, badge above): `npm audit` at high severity or above on production dependencies for cli, circuits, evm, frontend and scripts; RustSec `cargo audit` (two advisories ignored with documented reason, both only via the host/test side of soroban-sdk, not in the deployed wasm); CodeQL for JavaScript/TypeScript; `cargo fmt --check` and `cargo clippy -D warnings`.
- **Admin attack tested end to end:** propose a treasurer rotation, execute early and get blocked, guardian vetoes, execute after the veto and get blocked again, live on testnet and in contract tests (trust table below).

That is internal security auditing and testing, done and evidenced. The counterweight, stated plainly: **no independent external audit has been done yet**, so none is claimed. The audit packet above is the handover for one, and mainnet use would need it first.

## Limits

- Testnet only (Stellar testnet, Base Sepolia, Arbitrum Sepolia), small amounts, no mainnet readiness claimed. Background check, 2026-12-25: `node scripts/mainnet-readonly.mjs` simulated (never signed or submitted, no spend) Reflector mainnet oracle `CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN` reads, BTC 49487.32 and USDC 0.99970 at ledger 66185484, so the same oracle interface answers on mainnet. Scrub itself is not deployed on mainnet.
- No independent external audit yet; the internal security checks above are documented in [docs/AUDIT_PACKET.md](docs/AUDIT_PACKET.md), which is prepared as the handover for an auditor.
- Trusted setup is hackathon-grade: three phase-2 contributions by non-independent contributors, not a production ceremony.
- Attestors are fixed in the registry constructor at deploy; one operator could still hold multiple attestor IDs, so distinctness is an off-chain trust assumption. Adding or rotating attestors later is timelocked with guardian veto (trust table below).
- Contracts self-extend TTL on use; an idle contract still needs a keepalive before its TTL lapses.
- Recovery is the named exception to the gate claim: admin proposes, 48-hour public timelock (`RecoveryTooEarly` #27 before it), execution needs admin authorization plus the treasurer ML-DSA-65 signature over the exact proposal, and admin can cancel before execution. No instant or single-key drain; the testnet admin is a real 2-of-2 Stellar multisig account. Recipient needs a USDC trustline. See [docs/LIMITS.md](docs/LIMITS.md).
- ML-DSA-65 signatures are post-quantum; the Groth16 BN254 proof is not, so no quantum-private claim.

Details: [docs/LIMITS.md](docs/LIMITS.md).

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
| Stolen admin cannot rotate treasurer and execute | Router test `admin_hole_attack_rotate_propose_wait_execute_fails_after_guardian_veto`; live matrix rows admin propose / too-early / guardian veto / execute-after-veto |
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

[EVIDENCE.md](docs/EVIDENCE.md) full matrix, attack table, timing, contract links. [LIMITS.md](docs/LIMITS.md) scope and known limits. Background extras: [MESSAGING_RAILS.md](docs/MESSAGING_RAILS.md) Axelar and LayerZero audit-trail messages, with no tokens moving over the messaging rails; [DETAILS.md](docs/DETAILS.md) environment variables, fees and yield detail. [PRODUCT.md](docs/PRODUCT.md), [AUDIT_PACKET.md](docs/AUDIT_PACKET.md), [CEREMONY_TRANSCRIPT.md](docs/CEREMONY_TRANSCRIPT.md), [PAUSE_RUNBOOK.md](docs/PAUSE_RUNBOOK.md), [PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md). [ARCHITECTURE.md](ARCHITECTURE.md) contracts, gate flow, trust boundaries. [STATUS.md](STATUS.md) full status record.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, test-peg-reader (test only), common; mock-rails and spike remain for tests and are not deployed.
- `circuits/` Circom reserves and position circuits, setup, proof helpers. `cli/` keygen, verify, attack. `ops/` signer service, audit packet, indexer snapshot reader, alert checks, ceremony tooling.
- `frontend/` evidence site source (Vite + React); `dashboard/` committed production build served by GitHub Pages. `evm/` ScrubVaultV2, position verifier, receivers. `scripts/` deploy, demo, attack, link audit.
- `deployments.json` machine-readable headline route, contracts, hashes and evidence matrix. `deployments.v1.json` previous deployment record (tag `v1-final`).

MIT licensed, see [LICENSE](LICENSE), except the snarkjs-generated Solidity verifiers (for example `evm/contracts/ScrubPositionVerifier.sol`), which retain their GPL-3.0 headers. Created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
