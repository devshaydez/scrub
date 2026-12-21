# Scrub

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Scrub is a proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. A fund treasurer moving USDC from Stellar to a yield venue today waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves. Scrub makes the transfer itself pass the gates, and any failure means no burn.

Dashboard: https://devshaydez.github.io/scrub/dashboard/
Repo: https://github.com/devshaydez/scrub

Built on Stellar's own primitives: Soroban's native ML-DSA-65 signature verification (CAP-87, Protocol 30, mainnet activated 23 Nov 2026), BN254 host functions for on-chain Groth16 proof verification (CAP-74, Protocol 25, mainnet 22 Jan 2026), and Circle CCTP on Stellar (mainnet support added May 2026, https://developers.circle.com/release-notes/cctp-2026). Dates: https://developers.stellar.org/docs/networks/software-versions

## The four gates

1. **ZK reserves proof bound to a signed report.** A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied by a Poseidon commitment, without revealing balances.
2. **USDC/USD peg gate + NAV valuation quorum.** Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price, for funds whose reserves are BTC or other non-stablecoin assets.
3. **ML-DSA-65 authorization.** A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the exact route, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87).
4. **Policy and circuit breaker.** Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check.

## Evidence: headline route

One route ID for burn, mint, credit and supply: `0x3b5f394f8902bc6ce6e8793e2c3496b09eb6c270d8e530967541629919762cca`

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.3M of 100M CPU | https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99979, RedStone 0.99980), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 45583.83, RedStone 45533.87, Chainlink 45643.16) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6 |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6 |
| Yield | Supplied to Aave v3, 1.2472% APR, read back 2026-12-21 09:04 UTC block 74610071, totalAssets 940,001 vs totalShares 940,000 | https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3 |
| Attack lab | 15 bad routes blocked, each by a named gate (14 run by `make attack`, plus duplicate attestor signer in the evidence matrix); evidence matrix 39 rows, 17 PASS, 22 BLOCKED | README attack lab table |
| Tests | 125 passing: 25 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops | `make test` |

Measured, headline route, 21 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 7 seconds, mint to credit 12 seconds, credit to supply 5 seconds, attest to supply 29 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0xeA144655E1bA19c4d428569266E21a25BFad7835` (Circle forwarding relayer). Same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (delivered to Arbitrum Sepolia receiver, receivedCount=1); no tokens move over either messaging rail.

Contracts: router `CAIWA2IYY2AWTIOMT4Y54HU7P2LFLXCSG36T477J2FLXFYNTF445SXI5`, quorum `CAPFFNYHAYEOA5IEVXD5UKU3XUXC4OCL33SAN6BVDA5PXEQ5KKC5XBS3`, attestor registry `CCUE2D5NXPIZRNYFPFKTO37JMPBSKPY3ULJ5XBA3USY7XFK2XVZELWNX`, vault `0xb05e1ea9C1a92bfB4CB1b5255A09A16036A8043A`.

Check it yourself, no keys, no funds, Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

## Market and need

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

## Honest limits

Not claimed: quantum-private (Groth16 on BN254 is not post-quantum), private yield (positions are commitment-based, amounts and hashes are public), that balances are true on any chain (the proof shows the attestors' stated balances cover liabilities), mainnet readiness, an audit, or a production trusted setup (hackathon-grade, disclosed, with a production multi-party ceremony plan). Axelar and LayerZero are audit-trail messaging extras, not settlement; no tokens move over either rail, CCTP settles the money. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum. No customers or traction claimed. Testnet only. Known limits, stated plainly: distinct attestors are admin-registered with a possession proof at registration, so distinctness is still an admin-trust assumption (one operator could hold multiple IDs); quorum limit changes are bounded on-chain and emit events, and admin transfer is two-step, but the admin remains a trusted operator; contracts self-extend TTL on use, but an idle contract still needs a keepalive before its TTL lapses; Groth16 G1 and IC points are checked on-chain, while G2 on-curve/subgroup validation is whatever the Soroban pairing host function enforces (soroban-sdk 30 exposes no G2 check), stated in the code; the trusted setup had three phase-2 contributions by non-independent contributors (same operator/machine, `docs/CEREMONY_TRANSCRIPT.md`), not a production ceremony; mock-rails and spike contracts remain in the repo for tests but are not deployed and not wired into the router (non-CCTP rails revert `RailNotAllowed` #22). The run-your-own path is `make deploy-testnet` (fresh Stellar + EVM deploy, rewrites `deployments.json`), fund the router, then `scripts/fresh-headline-route.mjs`; `make demo` runs setup/quorum/attest and the CCTP route is `scripts/demo.mjs route-cctp`.