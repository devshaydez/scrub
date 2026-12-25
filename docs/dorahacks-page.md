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
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.4M of 100M CPU | https://stellar.expert/explorer/testnet/tx/00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99967, RedStone 0.99978), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 48467.49, RedStone 48559.87, Chainlink 48583.62) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7 |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264 |
| Yield | Supplied to Aave v3, 1.2476% APR; accrual read back 2026-12-25 02:06 UTC, totalAssets 940001 | https://sepolia.basescan.org/tx/0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6 |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix); evidence matrix 44 rows, 19 PASS, 25 BLOCKED | README attack lab table |
| Tests | 140 passing: 35 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops | `make test` |

Measured, headline route, 25 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 6 seconds, mint to credit 15 seconds, credit to supply 5 seconds, attest to supply 31 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0x39396b24dc4B170E7A179D28A3c9638A3935fEEc` (Circle forwarding relayer). Same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (delivered to Arbitrum Sepolia receiver, receivedCount=1); no tokens move over either messaging rail.

Contracts: router `CBJB4GHFWTAOXHVCQMIZIORBD62N4PZ4PALEUKRGVRSZHIK7P3J7SYMX`, quorum `CBSRUN4M5F6Y7DZIFA2CQUCPQ5BOKLJVYJZRGSB5FZOZEFTMBJILDVQD`, attestor registry `CDOQ6QTI23KXPJV3UUBPDQGADPW5IZD3NDURSBTPZUMOHS65DIYGKWJQ`, vault `0x5eea9cB26482dFB25DE7815BcD9359f89A1e2f8C`.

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
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/e9ee05db129b71a7c5abbc430114676b72f756a442b31564168a1f1195d99c5a) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/0adb5425a2025fcd384f06278899563c9a8aeb35641eb42cb9cdbbbb7d26f490) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/563f9cc5a3eac042aaa8e4c15ca5ac5c7fc5c166802e1dbd9f1c12c0156bc4ae) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/62e0a50753602cdb64cd9dddad76ab86ed8311ffa1c76ddd684328659fec7785) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/2fdac8dd0705154dda1e7ff2dd081c237e49b5bb33b00defda1afadb1a7d9c9c) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/0fadd6be67cb26ef4ac2c0bb4563b5e574933aef923f6ec0416d7ae3efeee330) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/380cfbbb905d9842c67cee578d0ff5ae8f5f117758294697dc9c7607e56a6386) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/567910b40954491eb8b4e5e95574a0a0349c767ffe287e2c55b87b89de811e7e) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/eed63954a1996cf3cd9a0930db6be2494d1b07f59f2e348d59c22b4228e2ec38) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/15ab58884fefbafed38d26c1fbc3aafbc20dcb999d4e0ad23cad97ab90f4e53e) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/5efb0c8c7899dd5edf53c45f62d7fce31a2ef99ed9074723c5dfb0b076816bd7) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/ace7964cc73fa504b0d772f0f05910f612b5edadaf7be7db2d36e3a9556119e3) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/945091040fc81a98692d48748b4a671f8797207b3f9880c3a05117e2df530734) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/f00111d89118dd0746ef1acb49b029983051744894e3ae82d8a9f43e38e6805f) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/197fabfbbe67433e830016fd52473b1d8fa3f7da61288e799c08415b22bd83d6) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/0cf9badee538d3d2743a8b5285a8a90af537efd8445f87b5b24c678af8377108) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CDOQ6QTI23KXPJV3UUBPDQGADPW5IZD3NDURSBTPZUMOHS65DIYGKWJQ` |
| Oracle quorum (Stellar testnet) | `CBSRUN4M5F6Y7DZIFA2CQUCPQ5BOKLJVYJZRGSB5FZOZEFTMBJILDVQD` |
| Router (Stellar testnet) | `CBJB4GHFWTAOXHVCQMIZIORBD62N4PZ4PALEUKRGVRSZHIK7P3J7SYMX` |
| Axelar adapter (Stellar testnet) | `CAZTYYVB566YRMXPJP2GJRVPTWLL2XDD7RJMW2UCK2QOI23PJ3CYDVPN` |
| LayerZero adapter (Stellar testnet) | `CDLS7TKJ62LAI5HY64FPEOQAEKSEWJPKA4VB5I7HHENBUUROGKWEQWPG` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CAR6IFOEL62KRHCZIR7THE4VME4M2UYOLX4O7BBBUFXPY2DKTU3HX2S4` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x5eea9cB26482dFB25DE7815BcD9359f89A1e2f8C` |
| Position verifier (Base Sepolia) | `0xD7cC9AEa935a1158fd675189E7460DA906c2eCb6` |
| Axelar receiver (Base Sepolia) | `0x4D6DEB929dDBeE29cfcb5D96dce5c335ac44A82f` |
| LayerZero receiver (Arbitrum Sepolia) | `0x527772Fe50ac922ade02D8595801A70267060c9e` |
| Matrix vault (Base Sepolia, test deployment) | `0x8f893349890e155BF06D18b9F3EC6F0f128e4E3B` |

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
- Recovery is the named exception: admin proposes, 48-hour public timelock, execution needs admin authorization plus treasurer ML-DSA-65 signature, admin can cancel; no instant or single-key drain

The full list, including admin-trust assumptions and test-only contracts, is in the README's Scope section. The production path is in its Roadmap.

## Tech stack

Soroban contracts (Rust), Circom Groth16 circuits, Circle CCTP, a Base Sepolia vault with Aave v3 supply, a Node CLI, and a read-only React site (Vite) for the evidence.

## Links

- Website: https://devshaydez.github.io/scrub/dashboard/
- Mirror: https://scrub-live.vercel.app/
- Repo: https://github.com/devshaydez/scrub
