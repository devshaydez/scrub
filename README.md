# Scrub

[![CI](https://github.com/devshaydez/scrub/actions/workflows/ci.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/ci.yml) [![Security](https://github.com/devshaydez/scrub/actions/workflows/security.yml/badge.svg)](https://github.com/devshaydez/scrub/actions/workflows/security.yml)

**Scrub stops a treasury from sending money unless the checks pass.**

Today, someone emails a PDF saying the reserves are fine, a person signs off, and the money is sent. Nothing stops the transfer if that PDF is old or wrong.

With Scrub, the transfer itself checks. The reserves must cover what is owed, USDC must be holding its dollar price, and the right people must sign. If any check fails, the money does not move.

**Try to break it:** [press "Try to move unbacked USDC"](https://scrub-live.vercel.app/). No wallet, nothing to install.

**Built for:** Stellar real-world asset issuers and fund treasuries moving customer USDC to Base to earn yield.

**Proof:** testnet transactions for blocked and successful runs in [docs/EVIDENCE.md](docs/EVIDENCE.md). The one named exception to the checks is a 48-hour timelocked recovery.

21 bad routes blocked on testnet, each by its named gate, in a 52-row evidence matrix with a transaction hash per row.

**Judging? Three minutes:** (1) press "Try to move unbacked USDC" at https://scrub-live.vercel.app/, (2) run `node cli/bin/scrub.js verify`, (3) open [docs/EVIDENCE.md](docs/EVIDENCE.md). Offline recorded-evidence check behind it: `node scripts/judge.mjs`.

## Try it in the browser first

Open https://scrub-live.vercel.app/ (mirror of https://devshaydez.github.io/scrub/dashboard/): the homepage demo routes 0.2 testnet USDC end to end through every gate, or press **Try to move unbacked USDC** and watch three attacks refused on-chain with explorer links. No wallet, no keys, nothing to install.

## Verify it: one command, no keys

```sh
git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

A pass prints one `PASS` line per check and ends with `RESULT: all public-data checks passed.` A failed check prints `FAIL` and exits 1; a network outage prints `UNREACHABLE` and exits 2, so an outage never reads as a failed deployment. Node 20, 22 or 24 LTS, no environment variables.

Demo video (95 seconds): https://youtu.be/PcMS9LQkHGM. One continuous session on the live UI: click Try to move unbacked USDC and watch three attacks refused, then the successful route with current deployment hashes.

## Proof

The headline route ran **29 seconds from attest to supply** on testnet, one route ID through burn, mint, credit and Aave supply:

- Burn: 1.00 USDC burned on Stellar after every gate passed. [Route tx](https://stellar.expert/explorer/testnet/tx/8d3f818cfd1bed0742ab8eac4fd759bb120d5a5b3d2b4e01cd91f877dffb735a)
- Mint: 0.94 USDC minted into the Base Sepolia vault. The 0.06 difference is Circle's CCTP forwarding fee, taken from the amount so no destination gas is needed; it is not a Scrub charge. [Mint tx](https://sepolia.basescan.org/tx/0xde4132ba9a96ce0d7b8179430d2c9cc238266b94bd718c2c1ca4300b0885a5bd)

Attest, credit and supply transactions, contract IDs and the full matrix: [docs/EVIDENCE.md](docs/EVIDENCE.md). Evidence site: https://devshaydez.github.io/scrub/dashboard/ and mirror https://scrub-live.vercel.app/. No wallet and nothing to install; the Verify screen re-checks the chain live from your browser.

## How it works

```mermaid
flowchart LR
  A[2-of-3 attestors sign report] --> B[ZK reserves proof]
  B --> C[Peg + NAV quorum]
  C --> R[On-chain reserve check]
  R --> D[Treasurer signs route]
  D --> E[Policy cap + allowlists]
  E --> F[CCTP burn on Stellar]
  F --> G[Mint + credit on Base]
```

Five gates, all before Circle CCTP burns any USDC, in two transactions:

1. **ZK reserves proof bound to a signed report.** A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, without revealing balances. Report epochs strictly increase and the signed minimum reserve ratio has an on-chain floor of 10000 bps.
2. **USDC/USD peg gate + NAV valuation quorum.** Reflector and RedStone USDC/USD must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. At least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price.
3. **On-chain reserve check.** The router reads the reserve account balance of the reserve token fixed at deploy (externally issued Circle USDC on Stellar testnet, not a token Scrub mints), prices it by the fresh USDC/USD peg readings, and blocks unless it covers the proved total cap at the signed minimum ratio (`ReserveShortfall` #34). Reserves moved after attestation block the route; liabilities stay private.
4. **ML-DSA-65 authorization.** A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the route, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87). Signatures bind the network, router, amount, destination, vault, nonce, expiry and rail.
5. **Policy and circuit breaker.** Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check, and no instant or single-key withdraw: router USDC leaves through a gated route, or through timelocked recovery (admin proposes, 48-hour public delay, admin authorization plus treasurer ML-DSA-65 signature to execute, admin can cancel).

Gate table with the hole each gate closes, who-can-change-what table and claim-to-test table: [docs/DETAILS.md](docs/DETAILS.md).

Built on this year's Stellar upgrades: native ML-DSA-65 verification in Soroban (CAP-87, Protocol 30 "Bell"), BN254 host functions for on-chain Groth16 verification (CAP-74, Protocol 25 "X-Ray"), Circle CCTP on Stellar, and Reflector, RedStone and Chainlink oracle readings in the quorum. Dates: [Stellar software versions](https://developers.stellar.org/docs/networks/software-versions); CCTP: [Circle release notes](https://developers.circle.com/release-notes/cctp-2026).

## More ways to try it

- Offline recorded-evidence check, no network or keys: `node scripts/judge.mjs` rechecks the 52-row matrix, blocked attacks, headline hashes, fee arithmetic and test-count sums in `deployments.json` (also `make judge`).
- Every blocked attack, no keys or funds: `node cli/bin/scrub.js attack` (recorded results from `deployments.json`; each blocked row's transaction is linked in [docs/EVIDENCE.md](docs/EVIDENCE.md)).
- Break it from the CLI, no keys: `node cli/bin/scrub.js break-it` creates a throwaway friendbot account and simulates one-signature, over-cap and stale/bad-signature requests against the deployed router. Simulations only; nothing is submitted and no funds move.
- Break it in the browser: the Developers screen of the [evidence site](https://devshaydez.github.io/scrub/dashboard/) (mirror: https://scrub-live.vercel.app/) runs three real attacks against the prefunded demo sandbox, each submitting a failing testnet transaction and showing the blocked error with its explorer link. The same screen routes 0.2 testnet USDC from the demo sandbox, with mint, credit and supply updating after the burn.
- Your own fresh route end to end, no keys or funds (throwaway account and keys, sandbox router, ZK proof, an over-cap route refused, then a real 1 USDC CCTP burn; headline evidence untouched): `cd scripts && npm ci && cd ../circuits && npm ci && cd .. && node scripts/live-route.mjs`

## Market

[RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs, with only about 0.1% (about $4.2M) used as DeFi collateral. [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026) put tokenized RWAs on Stellar at $4.10B at 30 Sep 2026. Different dates and counting methods, not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. RedStone's Proof of Reserve docs put the gap plainly: "Without onchain PoR, DeFi protocols accepting a tokenized asset as collateral are relying on periodic audit reports or issuer trust" ([RedStone PoR docs](https://docs.redstone.finance/docs/stage1-market-data/proof-of-reserve/)). Scrub is the enforcement side of that gap: the transfer itself refuses unless the proof, prices and approvals pass.

Target market, short: Stellar RWA issuers and fund treasuries moving customer USDC to a yield venue (the Spiko and Franklin Templeton funds RedStone names are market examples). Buyer, prior art, pricing hypothesis, pilot offer and reproducible mainnet market snapshot: [docs/MARKET.md](docs/MARKET.md).

## Security checks done

Documented in [docs/AUDIT_PACKET.md](docs/AUDIT_PACKET.md), written for an independent auditor: invariants checked, adversarial, boundary, access-control and reentrancy analysis, and static and dependency analysis. What has actually been run:

- **185 tests passing** (74 contract, 22 CLI, 48 circuit, 29 EVM, 12 ops), plus seeded property/fuzz-style sweeps counted separately: 512 seeded invariant scenarios (17,665 cases: no burn without all gates, routed total never over the proved cap, old epoch never routes, recovery never early), 64 router cases proving recovery never executes before its delay, 12 valid circuit cases prove and verify and 12 over-liability cases are rejected. CI runs the same suites on every push and fails if the committed `dashboard/` differs from the `frontend/` source.
- **21 bad routes blocked live on testnet**, each by its named gate, in the 52-row evidence matrix above.
- **Dependency and static audits in CI** (Security workflow, badge above): `npm audit` at high severity or above on production dependencies for cli, circuits, evm, frontend and scripts; RustSec `cargo audit` (two advisories ignored with documented reason, both only via the host/test side of soroban-sdk, not in the deployed wasm); CodeQL for JavaScript/TypeScript; `cargo fmt --check` and `cargo clippy -D warnings`.
- **Admin attack tested end to end:** propose a treasurer rotation, execute early and get blocked, guardian vetoes, execute after the veto and get blocked again, live on testnet and in contract tests.

Internal security work is evidenced above, and the audit packet is prepared for an independent auditor; external audit is the mainnet gate.

## Scope and trust boundaries

- Core route proven live on Stellar and Base Sepolia testnets (Arbitrum Sepolia appears only in the optional LayerZero audit-trail extra), with a recorded mainnet oracle read (2026-12-26, BTC 48909.26, USDC 0.99982, ledger 66194955); mainnet deployment follows the external audit.
- Admin is a 2-of-2 Stellar multisig account; the guardian is a separate account whose only power is vetoing pending loosening changes. Loosening changes are timelocked 48 hours with guardian veto; tightening is instant. Table: [docs/DETAILS.md](docs/DETAILS.md).
- Three phase-2 trusted-setup contributions with published transcript and pinned verification-key hashes; an independent multi-party ceremony is the production step. Recovery is the named exception: 48-hour timelock, admin plus treasurer signature, no instant/single-key drain. Idle contracts need TTL keepalive. Groth16 is not post-quantum; ML-DSA-65 signatures are.
- What the reserve check proves, plainly: a balance at route time, not ownership or that the funds are unborrowed. On testnet, the reserve is externally issued Circle USDC (20 USDC in the reserve account) priced by the fresh USDC/USD peg readings, not a token Scrub mints.
- What the ZK proof proves, plainly: the privately supplied reserve balances cover the liabilities at the signed ratio, for the exact report the attestors signed, without revealing balances. Existence of those assets rests on the attestors who sign the report; the proof stops them signing one report and proving another, and the epoch and ratio floor stop stale or weak reports.

Full detail: [docs/LIMITS.md](docs/LIMITS.md).

## How to run

Judge path: the one command at the top, Node 20, 22 or 24 LTS. Full rebuild prerequisites, pinned: Node 24, Rust 1.100.1 (`rust-toolchain.toml`, wasm32v1-none), stellar-cli 30.1.0, circom 2.2.3 (circuits only), Foundry (EVM work only). Proving keys and witness wasm are committed as real binaries, no decode step. Environment variables: [docs/DETAILS.md](docs/DETAILS.md); none needed for the judge path.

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

[EVIDENCE.md](docs/EVIDENCE.md) full matrix, attack table, timing, contract links. [LIMITS.md](docs/LIMITS.md) scope and trust boundaries. [DETAILS.md](docs/DETAILS.md) gate, admin and claim tables, environment variables, fees and yield detail. Optional background extras, not part of the core product or settlement claim: [MESSAGING_RAILS.md](docs/MESSAGING_RAILS.md) Axelar and LayerZero audit-trail messages (LayerZero delivery on Arbitrum Sepolia), with no tokens moving over the messaging rails. [MARKET.md](docs/MARKET.md), [MAINNET_READINESS.md](docs/MAINNET_READINESS.md), [PRODUCT.md](docs/PRODUCT.md), [AUDIT_PACKET.md](docs/AUDIT_PACKET.md), [CEREMONY_TRANSCRIPT.md](docs/CEREMONY_TRANSCRIPT.md), [PAUSE_RUNBOOK.md](docs/PAUSE_RUNBOOK.md), [PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md). [ARCHITECTURE.md](ARCHITECTURE.md) contracts, gate flow, trust boundaries. [STATUS.md](STATUS.md) full status record.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, test-peg-reader (test only), common.
- `circuits/` Circom reserves and position circuits, setup, proof helpers. `cli/` keygen, verify, attack. `ops/` signer service, audit packet, indexer snapshot reader, alert checks, ceremony tooling.
- `frontend/` evidence site source (Vite + React); `dashboard/` committed production build served by GitHub Pages. `evm/` ScrubVaultV2, position verifier, receivers. `scripts/` deploy, demo, attack, link audit.
- `deployments.json` machine-readable headline route, contracts, hashes and evidence matrix. `deployments.v1.json` earlier deployment record from the same hackathon window (tag `v1-final`).

MIT licensed, see [LICENSE](LICENSE), except the snarkjs-generated Solidity verifiers (for example `evm/contracts/ScrubPositionVerifier.sol`), which retain their GPL-3.0 headers. 