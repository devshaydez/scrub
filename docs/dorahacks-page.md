# Scrub

USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain. The one named exception is timelocked recovery (below). Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

Scrub is a proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. Every commit in the repository (first commit 18 Dec 2026) and the `v1-final` deployment fall inside the 14 to 29 Dec 2026 hackathon window. Proposed pricing: 5 bps of the routed amount (0.05%, so $50 on a $100,000 route), charged per route. A fund treasurer moving USDC from Stellar to a yield venue today waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves. Scrub makes the transfer itself pass the gates, and any failure means no burn.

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

One route ID for burn, mint, credit and supply: `0xdd782c362be313fb03b4f079be7de0de86048c4652931779c3b0e6bbffb5fdee`

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 40.5M of 100M CPU | https://stellar.expert/explorer/testnet/tx/3fe1c788b364e3feda8d4c2102a189bd3f36104ab7eaa5d53b3d0fd61214d7fe |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99972, RedStone 0.99986), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 49296.87, RedStone 49129.10, Chainlink 49209.28) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/be2da4c4d87241b511241e7527078a4c4ee9234959bf8b0aa458ea2451bc9a93 |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0x70ca1926c8fbbb7eeab285c1ec3952a0bbe36341657c9ef3759d5d77668dd509 |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0xf46fbfe16eb123be74758d1e1a4463ddda86338acbd75331eec4fc5ffb9492da |
| Yield | Supplied to Aave v3, 1.2478% APR; accrual read back 2026-12-27 00:24 UTC, totalAssets 940001 | https://sepolia.basescan.org/tx/0x052804ecf9dc4dcb4dcede8b183dcda8bcc08b440cb8be51c7bbe5afb2782cb8 |
| Attack lab | 20 bad routes blocked, each by a named gate (19 in the attack lab, plus duplicate attestor signer in the evidence matrix); evidence matrix 51 rows, 21 PASS, 30 BLOCKED | docs/EVIDENCE.md |
| Tests | 180 passing: 73 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops; property sweeps counted separately | `make test` |

Measured, headline route, 27 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 6 seconds, mint to credit 14 seconds, credit to supply 5 seconds, attest to supply 30 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0xdE49f728EbDA1D9ED3cb3720526ad726833e8CaF` (Circle forwarding relayer). Optional audit-trail extras (not core, not settlement): same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (delivered to Arbitrum Sepolia receiver, receivedCount=1); no tokens move over either messaging rail.

Contracts: router `CBX6MLM5UM2TBMU4IOYLPVJJ5JIESPT32MCHB535VAZQZT7YSH6AWLCM`, quorum `CBUFLZJT5WOFXFVMEDN4WQVVNXIGNM224BJR6IBN7JYBTUSEGROAWBP3`, attestor registry `CCMQGF42KLWQ2LD6VM25YZUYXO2JZAIUMYPC2PW7PBGIPUJ4NZWVXQS4`, vault `0x6B39C858962D25B2F5d0310B8E17eE23855d9414`.

Check it yourself, no keys, no funds, Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

## Attack lab: 20 bad routes, all blocked

Each row was run against the live testnet contracts and blocked by the named check. You can run three of them yourself: the **Break it** button on the evidence site's Developers screen (https://devshaydez.github.io/scrub/dashboard/, mirror https://scrub-live.vercel.app/) submits a replayed-epoch, a forced 0.95 depeg (labeled test reader) and a 99.99% reserve-ratio attack against the demo sandbox and shows each blocked error with its explorer link. The same screen's mainnet panel shows a recorded 2026-12-26 Reflector mainnet simulation read, labeled recorded, beside a live mainnet ledger health check; nothing is signed or spent. Blocked rows link to the submitted transaction that failed on-chain, except reserves below liabilities, where no valid proof and therefore no transaction can exist.

| Bad route | Why it is blocked | Failed transaction |
|---|---|---|
| Reserves below liabilities | The proof cannot even be made, so the route never starts | no transaction exists (proof cannot be generated) |
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/fffeeef9ac7aa281673e2676c724dd8d2a2bb0b4a14f7bfc9f142a7cde9a53c3) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/d0129405746ab08abeaa402a8e1ccd52e2d7f7d4f2f1c8e94b53a20d5e6b0c9c) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/359488827eb6fd346e708d853bcc10bae7662fb3ad06dbe132b202fe84eefd94) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/d7fe723daf242b17b7f50fbed4e8fd8808d5cd06e62ad94150202dd14932ff2e) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/0e4d3240b5baa2878822d78d668a2c262a021c8e202c78b95dc630d429a8e73b) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/79f5a5037c4da4f9c559d171bb498e40ffe24d379178327565a1767e0c866f80) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/f2687990c12cce7e6f20458a75f3aa887aad7f7cd88094c4785714a8caff8a40) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/c61841c2b768a8835659dc23bd27263a15d900c5e6c725a290adb81147afdb2b) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/29831a5aef43f3d8269340cd1966c16e4583b0ba71d29a03652d22301da4c2ca) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/04ff6c64fc2b4f4d860a2a343c6aff7f27190d4972d733607378a0d7d261d7d2) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/ece4bbca95d7df33d6235c10b97a41d0d7abdbcc9383bdf392d9f4331876bf42) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/a1b3761666e28f1703e4ab3d02cfe4205e0dbfcef71d7c254e112728838853e9) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/e81ea07c6ffd72f9dcedc603ada9df20851d9651aba1ac73e74bf771cff86d07) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/dab56cd8bb7df967c31fc785faf076f88e796c5650b876c519a3676972adbd67) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/5bd4887ab1d6078a8df70a9ac2403ab17a64c2cca1e238c970cecaca3cce6ef3) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/e2c1de570c799c716d2ba662359b6a4cea8e0f6cd6d11305e45466eb3702e483) |
| Routing on a revoked old attestation | A newer reserves report revokes the old one | [tx](https://stellar.expert/explorer/testnet/tx/aa7bbec51751a72f8c48a2869b21bd2dd863ac95b050e66e7d93d2196c549819) |
| Splitting routes past the attested total | One attestation covers a proved total cap across split routes | [tx](https://stellar.expert/explorer/testnet/tx/40355820b4c2cf3f1fd91562c6145c89d8480d1b31a4b09cccce0807b71a970d) |
| A signature made for another router | Signatures are bound to this network and router | [tx](https://stellar.expert/explorer/testnet/tx/015415f2ada9779c17d1db8fb4ca8b48bf788367035d91c75c6a0bb34916d43c) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CCMQGF42KLWQ2LD6VM25YZUYXO2JZAIUMYPC2PW7PBGIPUJ4NZWVXQS4` |
| Oracle quorum (Stellar testnet) | `CBUFLZJT5WOFXFVMEDN4WQVVNXIGNM224BJR6IBN7JYBTUSEGROAWBP3` |
| Router (Stellar testnet) | `CBX6MLM5UM2TBMU4IOYLPVJJ5JIESPT32MCHB535VAZQZT7YSH6AWLCM` |
| Axelar adapter (Stellar testnet) | `CAXOZWVIGWZZ4VDBH62O2RXNY5EILAMCI5G5JVBE7HGVMPYDMKWDUJXL` |
| LayerZero adapter (Stellar testnet) | `CBABEBE2VGQB67DIJKQPHEEEM72SA6BP5L3RPVOH7MVRM54DZS24LL6S` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CDUISYNHVIL4XO7ZXWPLVX6R32RDSP3P4B73RUQFIS5CZFW4CAXQGFAD` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x6B39C858962D25B2F5d0310B8E17eE23855d9414` |
| Position verifier (Base Sepolia) | `0xCfB0d12291Fe348932357935c26308b7CE2abC87` |
| Axelar receiver (Base Sepolia) | `0xed250fAA8E400dF7b966aa5E7EC8dA137adD65f2` |
| LayerZero receiver (Arbitrum Sepolia) | `0x1899bc277C1FfA9269d275c9F5442151C8533E73` |
| Matrix vault (Base Sepolia, test deployment) | `0xaEAB61E092850cB8A3F0A01266e1B9a7C1684Def` |

## Fees on the headline route: 1 USDC becomes 0.94 USDC

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| Circle CCTP forwarding fee, taken from the minted amount | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0xdE49f728EbDA1D9ED3cb3720526ad726833e8CaF` (Circle forwarding relayer, from the mint transaction) |

The 0.06 USDC gap is the CCTP fee recorded in `deployments.json` (burned minus minted), not a Scrub charge. The credited 0.94 USDC was then supplied to Aave v3 under the same route ID.

## Market and need

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Funds named are market examples.

## Scope and security

- Core route proven live on Stellar and Base Sepolia testnets (Arbitrum Sepolia only in the optional LayerZero extra), with a recorded mainnet oracle read; mainnet deployment follows the external audit. Internal security work is evidenced in docs/AUDIT_PACKET.md (tests, property sweeps, bad routes blocked live, CI dependency audits and CodeQL), and the packet is prepared for an independent auditor
- Attestors attest; Scrub makes their signed report enforceable and auditable on-chain
- Signatures are post-quantum ML-DSA-65; the reserves proof is Groth16 on BN254
- Three phase-2 trusted-setup contributions with published transcript and pinned verification-key hashes; an independent multi-party ceremony is the production step
- Recovery is the named exception: admin proposes, 48-hour public timelock, execution needs admin authorization plus treasurer ML-DSA-65 signature, admin can cancel; no instant or single-key drain

The full list, including admin-trust assumptions and test-only contracts, is in docs/LIMITS.md. The production path is in docs/PRODUCTION_ROADMAP.md.

## Tech stack

Soroban contracts (Rust), Circom Groth16 circuits, Circle CCTP, a Base Sepolia vault with Aave v3 supply, a Node CLI, and a read-only React site (Vite) for the evidence.

## Links

- Website: https://devshaydez.github.io/scrub/dashboard/
- Mirror: https://scrub-live.vercel.app/
- Repo: https://github.com/devshaydez/scrub
