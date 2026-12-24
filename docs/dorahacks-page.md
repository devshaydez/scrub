# Scrub

USDC can't leave the treasury unless every gate passes. Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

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
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.4M of 100M CPU | https://stellar.expert/explorer/testnet/tx/0ea818d4d8edeec1055098bd1349bf38adcb309b551bbdd6d03765a8af986e10 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99967, RedStone 0.99978), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 48467.49, RedStone 48559.87, Chainlink 48583.62) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/9ef5780e98c811572bc25e91a2bf232674483e92a39c030b55a5d4803d64fca1 |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0x27020d770aeed616098759d50c5f790d0b893d583e333c01d31faa3220165c91 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0x170230baa62a356f4bd2a201e4f3c4794a81f720f89f4a0101bdb11fb8cc04d6 |
| Yield | Supplied to Aave v3, 1.2476% APR; accrual read back 2026-12-24 21:35 UTC, block 76131198 | https://sepolia.basescan.org/tx/0x15ff3e57f110f325e1efcf5bdd6ada2ef4161fe5ae1ab26a294957d88e0d7cac |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix); evidence matrix 41 rows, 17 PASS, 24 BLOCKED | README attack lab table |
| Tests | 130 passing: 30 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops | `make test` |

Measured, headline route, 24 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 7 seconds, mint to credit 14 seconds, credit to supply 5 seconds, attest to supply 31 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0x39396b24dc4B170E7A179D28A3c9638A3935fEEc` (Circle forwarding relayer). Same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (delivered to Arbitrum Sepolia receiver, receivedCount=1); no tokens move over either messaging rail.

Contracts: router `CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ`, quorum `CAJDBQCAHHWX7JMNGDRM7EIOLRFPDTDCYZ7A5J42BEBXPLDEBDL7HTAP`, attestor registry `CAF2PVJUH6WS5TAK2I65XYCF63BUJ7P6E3BERUR4RVTQOGDTPYWZS4PQ`, vault `0x24E10ae6667b4FF9087F1415ee4E548Ad6207b82`.

Check it yourself, no keys, no funds, Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

## Attack lab: 17 bad routes, all blocked

Each row was run against the live testnet contracts and blocked by the named check. Blocked rows link to the submitted transaction that failed on-chain, except reserves below liabilities, where no valid proof and therefore no transaction can exist.

| Bad route | Why it is blocked | Failed transaction |
|---|---|---|
| Reserves below liabilities | The proof cannot even be made, so the route never starts | no transaction exists (proof cannot be generated) |
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/4f2ef19ec1bb9c0f97990aa1c3948a86df54fa5e85d10b67d11cad21459f5df5) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/75304a9c2eaa44c9cf61db3c192ed12aae9a838c8f4657e172b1b588e59a07ec) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/6bc25808ebd5c2279f99acc6c3c1fd34b119aea8322a82bb9a7ae0f765032f69) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/627cef1dff3b0eeb4d95ddb709fa054cb65fc43136f68b6b0c80a82695dc7b97) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/afe63952188ed0e171b335d166b6eaf1f673a59252ba4fce85d22429e6065be8) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/a8704a42c632d39b09e431c8f34f20632dac77e8a15193082e90efda3ccf3c32) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/52618acb2168496fff4b06d34125b6265cc829267fd3171961a40021800137e3) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/bf494b5f48f38c18b025adbd26ba01b1cf733ac1c1ebf0d05d037ca14d40dfcb) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/8127ff2d47486643c4651a26dfa2dd0f0da55fbfd82254b50124a98fc411dcf6) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/1a5668f663c153d170f4f67383bae21be6d495853ff77d53e3f491ea955d705e) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/5f6d021f2aa41c26dbe841737833dcff3b88ee4fbbfdb0f689c321a707352fb2) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/4baaf9f8ae2520ccd80d6f4b06eac9226e22b5dfd847be49869533e58b63afc2) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/6aeab46db625836fcf9d2bf16cf006852c6e7361f1b5cbaf6a4913b0eab79067) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/8a4e8e5163314a26ca68237fec2088ab50e3ebe68401a7450166ff4692de7a13) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/bc6bef61315149cbe679b799462bc3076cf4a170bf4e7e39b1adc6a3c556e4d9) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/e4597c0a0b899d9bada09310e2ee507bc623da7ab348cb35dd7c436a5c51a670) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CAF2PVJUH6WS5TAK2I65XYCF63BUJ7P6E3BERUR4RVTQOGDTPYWZS4PQ` |
| Oracle quorum (Stellar testnet) | `CAJDBQCAHHWX7JMNGDRM7EIOLRFPDTDCYZ7A5J42BEBXPLDEBDL7HTAP` |
| Router (Stellar testnet) | `CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ` |
| Axelar adapter (Stellar testnet) | `CBQITYQVCQGK6KYBEGOMSJDS5JZ6ZM6ICIXZGNN4E6AJMLOAZHECPVX7` |
| LayerZero adapter (Stellar testnet) | `CCPRV3JL6EHRRW6NOZGZBNU4PDK4LTVWXLGYUCVC73K4ROQXXWSHVCTS` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CCLSKAKBJNXYKT3DYOTSFBNVYELNEVSWQB7Y4DAGAYPB2QFQGJPXAJIR` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x24E10ae6667b4FF9087F1415ee4E548Ad6207b82` |
| Position verifier (Base Sepolia) | `0x43ac466033843Bfb5678Fa855EF6575fa8f1Ace0` |
| Axelar receiver (Base Sepolia) | `0x9f3Df5914Cbb19b5F004cdD77B479C6dB4433C02` |
| LayerZero receiver (Arbitrum Sepolia) | `0xE3864Dbe7e77eeeEb02fabE1cfbc3670cE49F8b2` |
| Matrix vault (Base Sepolia, test deployment) | `0xFE52d915F5B7361B67E8a4135b83c1b3D1227Fc6` |

## Fees on the headline route: 1 USDC becomes 0.94 USDC

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| Circle CCTP forwarding fee, taken from the minted amount | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0x39396b24dc4B170E7A179D28A3c9638A3935fEEc` (Circle forwarding relayer, from the mint transaction) |

The 0.06 USDC gap is the CCTP fee recorded in `deployments.json` (burned minus minted), not a Scrub charge. The credited 0.94 USDC was then supplied to Aave v3 under the same route ID.

## Market and need

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

## Honest limits

- Testnet only, small test amounts, no audit
- The attestors still attest, Scrub makes their report enforceable and auditable and does not claim trustless solvency
- Signatures are post-quantum, the reserves proof (Groth16 on BN254) is not
- The trusted setup is hackathon-grade (three phase-2 contributions by one operator, not a production ceremony)
- No customers or traction are claimed
- No admin or treasurer recovery withdraw, deliberately, because any recovery path would let USDC leave without every gate passing; USDC sent to the router is stuck if the gates can never pass again, so fund only what is meant to be routed

The full list, including admin-trust assumptions and test-only contracts, is in the README's Scope section. The production path is in its Roadmap.

## Tech stack

Soroban contracts (Rust), Circom Groth16 circuits, Circle CCTP, a Base Sepolia vault with Aave v3 supply, a Node CLI, and a read-only React site (Vite) for the evidence.

## Links

- Website: https://devshaydez.github.io/scrub/dashboard/
- Mirror: https://scrub-live.vercel.app/
- Repo: https://github.com/devshaydez/scrub
