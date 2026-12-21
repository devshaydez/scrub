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

One route ID for burn, mint, credit and supply: `0x93bbfdd1d68390e054e95c4b842ea3b9858cc46685e5c0ad62f36109c3f1f44d`

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.1M of 100M CPU | https://stellar.expert/explorer/testnet/tx/be0e8ca9f59f3bdfbd43f14e4e2683676ddc908fcd11ad116299afe86b285006 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99973, RedStone 0.99977), BTC/USD NAV quorum 3 of 3 fresh and agreeing | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/b388578cb71685d2c78b3702a38581ec7d551c48200f34758ee975e1eb7750db |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0xefeeeb2effc9cc574fba83715944661863db8408b89b5b49bdedbff56e1fc644 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 939,988, totalAssets 7,820,109 -> 8,760,109 | https://sepolia.basescan.org/tx/0x86e68c24d3d424592914be66965b38a7bcffa311e7cb80e690f7d529616e661f |
| Yield | Supplied to Aave v3, 1.247% APR, read back 2026-12-19 07:14 UTC block 73713136, totalAssets 8,760,109 vs totalShares 8,759,985 | https://sepolia.basescan.org/tx/0xfc96e8f13ed6030b79f51368cfbe947ded374d86eda656278d1fa843e265a6a9 |
| Attack lab | 14 bad routes blocked, each by a named gate (13 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | README attack lab table |
| Tests | 124 passing: 24 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops | `make test` |

Measured, headline route, 19 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 6 seconds, mint to credit 13 seconds, credit to supply 2 seconds, attest to supply 26 seconds end to end.

Contracts: router `CBAVHOA3ZDQKNSBQBLTM3UPLXKGNEWZXXFWQY6CF4YPSHCITGB4N7QML`, quorum `CDOBMDWF4CC3VHHEW77VHYDO5ZHIBPZ7LDFRYLIL4XMXMT4XFRJJMSUG`, attestor registry `CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH`, vault `0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A`.

Check it yourself, no keys, no funds, Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

## Market and need

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

## Honest limits

Not claimed: quantum-private (Groth16 on BN254 is not post-quantum), private yield (positions are commitment-based, amounts and hashes are public), that balances are true on any chain (the proof shows the attestors' stated balances cover liabilities), mainnet readiness, an audit, or a production trusted setup (hackathon-grade, disclosed, with a production multi-party ceremony plan). Axelar and LayerZero are audit-trail messaging extras, not settlement; no tokens move over either rail, CCTP settles the money. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum. No customers or traction claimed. Testnet only. Known limits in the deployed contracts, stated plainly: the treasurer signature does not bind the rail choice and the attestor signature does not bind `min_ratio_bps`; distinct attestors are admin-registered, so distinctness is an admin-trust assumption (one operator could hold multiple IDs); the admin can change quorum limits without on-chain bounds; core contracts do not extend their own TTL; Groth16 G2/IC points are not fully checked on-chain; mock-rails remains wired as a local rail option and the spike contract is deployed by the deploy script. Fixing these needs a redeploy, which would rewrite every recorded hash, so they are disclosed here instead of silently changed. The run-your-own deploy path is incomplete and `make demo` runs the proven CCTP path in `scripts/demo.mjs`.

MIT licensed. Built during the Stellar Hacks: Full Orbit window.
