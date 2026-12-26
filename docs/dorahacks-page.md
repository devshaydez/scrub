# Scrub

USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain. The one named exception is timelocked recovery (below). Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

Scrub is a proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. A fund treasurer moving USDC from Stellar to a yield venue today waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves. Scrub makes the transfer itself pass the gates, and any failure means no burn.

Website: https://devshaydez.github.io/scrub/dashboard/
Mirror: https://scrub-live.vercel.app/
Repo: https://github.com/devshaydez/scrub

Built on Stellar's own primitives: Soroban's native ML-DSA-65 signature verification (CAP-87, Protocol 30, mainnet activated 23 Nov 2026), BN254 host functions for on-chain Groth16 proof verification (CAP-74, Protocol 25, mainnet 22 Jan 2026), and Circle CCTP on Stellar (mainnet support added May 2026, https://developers.circle.com/release-notes/cctp-2026). Dates: https://developers.stellar.org/docs/networks/software-versions

## What Scrub does, step by step

1. Attestors sign a reserves report, and a zero-knowledge proof shows the stated reserves cover the stated liabilities without revealing the balances.
2. Price checks run: the USDC price must be on its peg, and independent price sources must agree on the value of the reserves.
3. The treasurer signs the exact transfer: amount, destination, vault, and expiry.
4. If every check passes, the USDC is burned on Stellar and minted by Circle into the destination vault on Base. If any check fails, nothing moves.
5. The vault credits the position under the same route ID and supplies the USDC to Aave to earn yield.

## The four gates

1. **ZK reserves proof bound to a signed report.** A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied by a Poseidon commitment, without revealing balances. Report epochs must strictly increase and the signed minimum reserve ratio has an on-chain floor of 10000 bps.
2. **USDC/USD peg gate + NAV valuation quorum.** Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price, for funds whose reserves are BTC or other non-stablecoin assets.
3. **ML-DSA-65 authorization.** A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the exact route, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87).
4. **Policy and circuit breaker.** Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check.

## Evidence: headline route

One route ID for burn, mint, credit and supply: `0x82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02`

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.7M of 100M CPU | https://stellar.expert/explorer/testnet/tx/8797651d5000cbd00e9a5d5a3ed66640228e1173e14b629cfa543cf932946677 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99970, RedStone 0.99976), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 49487.32, RedStone 49521.48, Chainlink 49548.40) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/7e2f490bfb98f87fe704aab2a9f38a3a04448b7ba6a862c00fe88d1299efe38d |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0x1f26d759deec8b36edb6b6adee34ad25ecccdf7d54a1aae317730504605e31f8 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0xc48de122b818611d68af844b23d5ea8ddda3769f82e1cd91496a59f9556b85af |
| Yield | Supplied to Aave v3, 1.2477% APR; accrual read back 2026-12-25 17:49 UTC, totalAssets 940001 | https://sepolia.basescan.org/tx/0x77cc60076c77d457ac37b6c87c32c76f8da6ac0c39fb360cc8e52e08f35025ba |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix); evidence matrix 48 rows, 21 PASS, 27 BLOCKED | docs/EVIDENCE.md |
| Tests | 157 passing: 52 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops; property sweeps counted separately | `make test` |

Measured, headline route, 25 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 8 seconds, mint to credit 12 seconds, credit to supply 2 seconds, attest to supply 33 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0x4D5205480996B93d2307Fa72BaC54048B1E9065e` (Circle forwarding relayer). Same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (1 USDC burned on Stellar after all gates, nonce 1, route ID 82887420…); no tokens move over either messaging rail.

Contracts: router `CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK`, quorum `CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB`, attestor registry `CBOMOH4YCNRF7AP3KQA2UKLWED46PEXTACPVE4ANNLR4SALRQWJEHY6P`, vault `0x10Fd739A14c8da5F6beA760cB46Eb5F7C2a06ce7`.

Check it yourself, no keys, no funds, Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

## Attack lab: 17 bad routes, all blocked

Each row was run against the live testnet contracts and blocked by the named check. You can run three of them yourself: the **Break it** button on the evidence site's Developers screen (https://devshaydez.github.io/scrub/dashboard/, mirror https://scrub-live.vercel.app/) submits a replayed-epoch, a forced 0.95 depeg (labeled test reader) and a 99.99% reserve-ratio attack against the demo sandbox and shows each blocked error with its explorer link. The same screen's mainnet panel shows a recorded 2026-12-25 Reflector mainnet simulation read, labeled recorded, beside a live mainnet ledger health check; nothing is signed or spent and Scrub is not deployed on mainnet. Blocked rows link to the submitted transaction that failed on-chain, except reserves below liabilities, where no valid proof and therefore no transaction can exist.

| Bad route | Why it is blocked | Failed transaction |
|---|---|---|
| Reserves below liabilities | The proof cannot even be made, so the route never starts | no transaction exists (proof cannot be generated) |
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/247f1bdded5c5fb9d9738549214bdf3afe8fb356418cb20d7e53c579634e6280) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/6a2ef506db98ad4e2c47e7f238272319415204e50327ec8f131dff1101698053) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/e9d331cf5810b9e7b1106a98b7a7c5d0af00d9bc566be191e17bac99f1673098) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/1621ca0b063db9a4df7d5e555a72978120a46e457fbacbbc00a4119cdf6856ba) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/92a64b5ce5715ddf38697dac64c0c9c1c095d1e5238fea9a65c6742a1197d27c) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/4d1d582b4d6c95488d5ba159cea87b2794ea8b6d3dc491e358ab241dfbc1ec2b) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/374a0c23da7c35da0f2637f3d174dea66a25ae98f8d75773252f95970a89a7a5) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/9ee984a4ad9c42b6650dbbfd07378266c72fe1d31c5fc15347d02b586847a7c2) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/911c14aacd81c40b7b73f2e0498bc72fe1050555d76e00fb633148960d524a96) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/10118e84d0080b6ac034e0c19c620410bda6910bef694631b0941bb8e8614676) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/7c09f855e3a8aba1e5dc4b4a3e7ae7135226a4086ebe527a8d6ae38fe2363824) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/2c339927bce0cdc4597720604f144783abd8174d8a99b1e18a5591bdc7a4b4c8) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/2a6532cf5ca4b05efb367e724ad727b991e92ba75384c92f8011675389f38fab) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/2b9e845a48d6723027813f98d0d8a906e670d91f61ed2a3a3dfe1c63588ed749) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/dae437be18bbab538fe8d38863cfc832e4dd6fe436967feae108bf532d4bf787) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/6f1856da27b9be6225a370dac8ed0e557436a5e27225f4d9f3ecfd21de694841) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CBOMOH4YCNRF7AP3KQA2UKLWED46PEXTACPVE4ANNLR4SALRQWJEHY6P` |
| Oracle quorum (Stellar testnet) | `CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB` |
| Router (Stellar testnet) | `CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK` |
| Axelar adapter (Stellar testnet) | `CCFQM7AM3D7LZQ52Y5TXMB4XVVRVEPBRGYE52F35WRYYR5NA2J673ACX` |
| LayerZero adapter (Stellar testnet) | `CBRUPF7D5MZ2DTHTSUDHA3P2JIJILUPFLW4JUQGXOI32LDNJ2OV6NCCY` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CCUCMCPILEHODFWMMHD4V76CI4BGZP3HUYAM3CL57MDMSRTS5WCAK6LB` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x10Fd739A14c8da5F6beA760cB46Eb5F7C2a06ce7` |
| Position verifier (Base Sepolia) | `0xC64f7D97Ba79C3B116F2D0bB0719a68a997AAd06` |
| Axelar receiver (Base Sepolia) | `0xBe5e685eDda461B0be868Ef367f43DE217076927` |
| LayerZero receiver (Arbitrum Sepolia) | `0xa6C52ffecC3B83EC8fD06880b17CE8ED7Bf39465` |
| Matrix vault (Base Sepolia, test deployment) | `0xdCD9498DF86e3Fc5BcCAeAaCCCb2c1d721E550bc` |

## Fees on the headline route: 1 USDC becomes 0.94 USDC

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| Circle CCTP forwarding fee, taken from the minted amount | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0x4D5205480996B93d2307Fa72BaC54048B1E9065e` (Circle forwarding relayer, from the mint transaction) |

The 0.06 USDC gap is the CCTP fee recorded in `deployments.json` (burned minus minted), not a Scrub charge. The credited 0.94 USDC was then supplied to Aave v3 under the same route ID.

## Market and need

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

## Honest limits

- Testnet only, small test amounts. Internal security auditing is done and documented in docs/AUDIT_PACKET.md (157 tests, plus property/fuzz-style sweeps counted separately, 17 bad routes blocked live, CI npm/cargo dependency audits and CodeQL); no independent external audit yet, and none is claimed
- The attestors still attest, Scrub makes their report enforceable and auditable and does not claim trustless solvency
- Signatures are post-quantum, the reserves proof (Groth16 on BN254) is not
- The trusted setup is hackathon-grade (three phase-2 contributions by one operator, not a production ceremony)
- No customers or traction are claimed
- Recovery is the named exception: admin proposes, 48-hour public timelock, execution needs admin authorization plus treasurer ML-DSA-65 signature, admin can cancel; no instant or single-key drain

The full list, including admin-trust assumptions and test-only contracts, is in docs/LIMITS.md. The production path is in docs/PRODUCTION_ROADMAP.md.

## Tech stack

Soroban contracts (Rust), Circom Groth16 circuits, Circle CCTP, a Base Sepolia vault with Aave v3 supply, a Node CLI, and a read-only React site (Vite) for the evidence.

## Links

- Website: https://devshaydez.github.io/scrub/dashboard/
- Mirror: https://scrub-live.vercel.app/
- Repo: https://github.com/devshaydez/scrub
