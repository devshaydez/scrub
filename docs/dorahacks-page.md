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
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.7M of 100M CPU | https://stellar.expert/explorer/testnet/tx/2d47f615d98e779d999e80bf09c522d1e1b64de0431268791a30b4cc4d0f790a |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99977, RedStone 0.99970), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 49305.05, RedStone 49275.18, Chainlink 49279.78) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/96a5d04ad77f11cfff2ea853658b561c4fd059f1bc0b4ff4cc8f222f7e9fd39d |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0xee6c35cbd610b7c14ea569294584199c597a963d686397288d4adfcba46617b1 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0xa60f2f58d3d4c61483032f0025458e92841ab85a336d6cf912aeed77362f906f |
| Yield | Supplied to Aave v3, 1.2476% APR; accrual read back 2026-12-25 05:06 UTC, totalAssets 940001 | https://sepolia.basescan.org/tx/0xfbcf8338c3a37c3e764c321fb7f646cf2cbf074a2e39bc60ef69ac3b488ff552 |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix); evidence matrix 48 rows, 21 PASS, 27 BLOCKED | docs/EVIDENCE.md |
| Tests | 142 passing: 37 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops | `make test` |

Measured, headline route, 25 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 8 seconds, mint to credit 12 seconds, credit to supply 2 seconds, attest to supply 27 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0xaa4e98fAED1116034a11526824F2b2460F5a066C` (Circle forwarding relayer). Same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (1 USDC burned on Stellar after all gates, nonce 1, route ID 82887420…); no tokens move over either messaging rail.

Contracts: router `CCM3NUDIS3QSJ37XUFCPTRFUW2YCUHIRI5I5F2KD3H7OJ7OOSB7ZV5ZI`, quorum `CBAADQVJJNX2TFODRWCFT3B2PSPWRIF5AQAUWFAJQRWQ3N6USJERW5XV`, attestor registry `CD5LRKC4A5K5WOC4B3L6NHXWRLZAOMILK2PSCOCU3SSB4LUR5Q6J4ARH`, vault `0x283f481F65BDa9743DB9d9C61c02B2660bf51b71`.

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
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/5c24c1b00541a38a3e666cd839e001a0f6f37240d1795939bbca703dab1dc723) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/e7a074a54f84475896ecf5a19059e4d7144f31aa29f80da7cf219bd07b1aeadf) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/1426818566c1a54dd2612ce62b00f37e24129ebb7ef320b336138c503384ffe4) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/74c06a44e1f4b67897593709cf9c6f346fcc19bb7644d25e9d9c8c680af86c7e) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/92c3f416bfbd80c4c476f630b5ea823b5e1ed7e331a31baa0d149b3b250b36b8) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/7a35c254f378114a370dd8e348db9064d8bf75a4d46095fa8935622670ca623b) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/cd12fe06b2ecaedc4ebaa86d7ee455f31906ca2bcd3c5b0718314c1580bc500d) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/e0736a25ddbb5dcad28245d7ebbd0c5cddbe7827f7831a947f0dcdd6b261736e) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/ca9da14a19efc8f8e6147452f8cbc812fcc8a8612a038997e81d4da9bb9dc747) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/2e8049aeb2bb0313ffe671ccc8901bcd13452888f08a43c468a14c4d56607e25) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/362cddc88ae12b32d8981bcf5983916ffca71c6a9f0d6cfb8d7faa106fa5ee0e) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/ae726b55e3cf2183f2bfe1b77afa3ac48b48d5f75e183911e046751181d190c7) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/9cd35fe6e0fd92b4acfcb238f0743874d139b4d4f170f595ab4ccdfe5d652497) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/1eafdad36750f1c49e325732850e64e18e2e16adb69a9e9ef87939147ed65446) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/f33561f3a3886a79fc031ff993efb44a3a864a0a48c071b5ccfb86fb4e346196) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/ce1fd711475bab0236b7dcdb0310d870811c99334b3483d2dd76f93621458781) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CD5LRKC4A5K5WOC4B3L6NHXWRLZAOMILK2PSCOCU3SSB4LUR5Q6J4ARH` |
| Oracle quorum (Stellar testnet) | `CBAADQVJJNX2TFODRWCFT3B2PSPWRIF5AQAUWFAJQRWQ3N6USJERW5XV` |
| Router (Stellar testnet) | `CCM3NUDIS3QSJ37XUFCPTRFUW2YCUHIRI5I5F2KD3H7OJ7OOSB7ZV5ZI` |
| Axelar adapter (Stellar testnet) | `CAV76WP46LQZCKSQBCFYIGD5ZTLS54PCIWATNFJ7UBX5X6EZMCMUXN2W` |
| LayerZero adapter (Stellar testnet) | `CAFPLCHXPIHVKMZUF7YYWV4B2GZDCWOVD6MCLLZEK64BES5RX5XLJ6MS` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CCECHWNBHZJREF2TLWZCFXQSEWFQ2BGM2JRF3EO2V2TYI4S63ZCAOEZV` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x283f481F65BDa9743DB9d9C61c02B2660bf51b71` |
| Position verifier (Base Sepolia) | `0x50c0cc857De8eBd336EaB6e059BeDd65812d5023` |
| Axelar receiver (Base Sepolia) | `0x4e6626c0B6E8d4919698Ed6DcA7b54cD6D553f27` |
| LayerZero receiver (Arbitrum Sepolia) | `0x310e7030D2b8B104223f602203acd0313f068503` |
| Matrix vault (Base Sepolia, test deployment) | `0x2b7bDD70C52f2A7A79d0ff0e007a80C0aba6F765` |

## Fees on the headline route: 1 USDC becomes 0.94 USDC

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| Circle CCTP forwarding fee, taken from the minted amount | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0xaa4e98fAED1116034a11526824F2b2460F5a066C` (Circle forwarding relayer, from the mint transaction) |

The 0.06 USDC gap is the CCTP fee recorded in `deployments.json` (burned minus minted), not a Scrub charge. The credited 0.94 USDC was then supplied to Aave v3 under the same route ID.

## Market and need

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

## Honest limits

- Testnet only, small test amounts. Internal security auditing is done and documented in docs/AUDIT_PACKET.md (142 tests with property/fuzz-style sweeps, 17 bad routes blocked live, CI npm/cargo dependency audits and CodeQL); no independent external audit yet, and none is claimed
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
