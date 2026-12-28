# Scrub

USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain. The one named exception is timelocked recovery (below). Scrub enforces a fund's sign-off on-chain: reserves proof, 2-of-3 attestors, peg and price checks, treasurer approval and spending limits, all before Circle CCTP burns any USDC.

Scrub is a proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. Every commit in the repository (first commit 18 Dec 2026) and the `v1-final` deployment fall inside the 14 to 29 Dec 2026 hackathon window. Proposed pricing: 5 bps of the routed amount (0.05%, so $50 on a $100,000 route), charged per route. A fund treasurer moving USDC from Stellar to a yield venue today waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves. Scrub makes the transfer itself pass the gates, and any failure means no burn.

Website: https://devshaydez.github.io/scrub/dashboard/
Mirror: https://scrub-live.vercel.app/
Repo: https://github.com/devshaydez/scrub

Built on Stellar's own primitives: Soroban's native ML-DSA-65 signature verification (CAP-87, Protocol 30, mainnet activated 23 Nov 2026), BN254 host functions for on-chain Groth16 proof verification (CAP-74, Protocol 25, mainnet 22 Jan 2026), and Circle CCTP on Stellar (mainnet support added May 2026, https://developers.circle.com/release-notes/cctp-2026). Dates: https://developers.stellar.org/docs/networks/software-versions

## What Scrub does, step by step

1. Attestors sign a reserves report, and a zero-knowledge proof shows the stated reserves cover the stated liabilities without revealing the balances.
2. Price checks run: the USDC price must be on its peg, independent price sources must agree on the value of the reserves, and the reserve account must still hold enough, priced by those sources, to cover the attested cap at its signed ratio.
3. The treasurer signs the exact transfer: amount, destination, vault, and expiry.
4. If every check passes, the USDC is burned on Stellar and minted by Circle into the destination vault on Base. If any check fails, nothing moves.
5. The vault credits the position under the same route ID and supplies the USDC to Aave to earn yield.

## The five gates

1. **ZK reserves proof bound to a signed report.** A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied by a Poseidon commitment, without revealing balances. Report epochs must strictly increase and the signed minimum reserve ratio has an on-chain floor of 10000 bps.
2. **USDC/USD peg gate + NAV valuation quorum.** Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price, for funds whose reserves are BTC or other non-stablecoin assets.
3. **On-chain reserve check.** The router reads the reserve account balance of the reserve token fixed at deploy (externally issued Circle USDC on Stellar testnet, not a token Scrub mints), prices it by the fresh USDC/USD peg readings, and blocks unless it covers the proved total cap at the signed minimum ratio (`ReserveShortfall` #34); reserves moved after attestation block the route, liabilities stay private.
4. **ML-DSA-65 authorization.** A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the exact route, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87).
5. **Policy and circuit breaker.** Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check.

## Evidence: headline route

One route ID for burn, mint, credit and supply: `0x299039c6277c67040f983d86a2bb1b0f2895c6c17e7006ccbf71793ed5fdc9d1`

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 40.5M of 100M CPU | https://stellar.expert/explorer/testnet/tx/177b3627554502a684891f873696a85a86593d4f59c680278a58bf5b2b530a18 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99971, RedStone 0.99977), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 49124.74, Redstone 49182.52, Chainlink 49158.18) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/8d3f818cfd1bed0742ab8eac4fd759bb120d5a5b3d2b4e01cd91f877dffb735a |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0xde4132ba9a96ce0d7b8179430d2c9cc238266b94bd718c2c1ca4300b0885a5bd |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0x5768ba4c32fc7af5d3c02a10487dff116c99ed3a8dff2022a3e84a652d7c9d2b |
| Yield | Supplied to Aave v3, 1.2478% APR; accrual read back 2026-12-28T08:41:56.854Z, totalAssets 940001 | https://sepolia.basescan.org/tx/0xa8d9332c463f3816d0df8de10fb1a02da2505a3d933104dbe8828d257bbd8927 |
| Attack lab | 21 bad routes blocked, each by a named gate (19 in the attack lab, plus duplicate attestor signer and reserve-shortfall in the evidence matrix); evidence matrix 52 rows, 21 PASS, 31 BLOCKED | docs/EVIDENCE.md |
| Tests | 185 passing: 74 contract, 22 CLI, 48 circuit, 29 EVM, 12 ops; property sweeps counted separately | `make test` |

Measured, headline route, 28 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 7 seconds, mint to credit 14 seconds, credit to supply 3 seconds, attest to supply 29 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0x4D5205480996B93d2307Fa72BaC54048B1E9065e` (Circle forwarding relayer). Optional audit-trail extras (not core, not settlement): same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (delivered to Arbitrum Sepolia receiver, receivedCount=1); no tokens move over either messaging rail.

Contracts: router `CBUVKX3PVYM7ODXL7CHXIRRGEIXZ724FOOWHQGLICFORP3HGZXNEFMIL`, quorum `CC6D6DF3HJLC7X4D7LKFYAISGN7IZW54FBVQVIPADGKCAJAO6VEVCZPD`, attestor registry `CD2J2PYG5D52URPFFPO6GOFV67XSXBCB3OFIT7EAG4IXSFAWESBPK6N3`, vault `0x32Ea93c58319a26D2aB26A91C4FB6FEa22266004`.

Check it yourself, no keys, no funds, Node 20, 22 or 24 LTS:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

## Attack lab: 21 bad routes, all blocked

Each row was run against the live testnet contracts and blocked by the named check. You can run three of them yourself: the **Break it** button on the evidence site's Developers screen (https://devshaydez.github.io/scrub/dashboard/, mirror https://scrub-live.vercel.app/) submits a replayed-epoch, a forced 0.95 depeg (labeled test reader) and a 99.99% reserve-ratio attack against the demo sandbox and shows each blocked error with its explorer link. The same screen's mainnet panel shows a recorded 2026-12-26 Reflector mainnet simulation read, labeled recorded, beside a live mainnet ledger health check; nothing is signed or spent. Blocked rows link to the submitted transaction that failed on-chain, except reserves below liabilities, where no valid proof and therefore no transaction can exist.

| Bad route | Why it is blocked | Failed transaction |
|---|---|---|
| Reserves below liabilities | The proof cannot even be made, so the route never starts | no transaction exists (proof cannot be generated) |
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/8c299f267e758996372360bd6f3f2c93351300e93a51384f61ef8332316da442) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/4ebe823c48796b05b42331cbaa019617e8ad4950e48cdab169703f08d5071987) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/9f535fd7c424982f29797760e8897a004af5941a367e845184c8953d57bb4a06) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/c6f625f0a4023fd86f8c63e5bcf6141d7d11f9277f0fb24a1ceb31c1ddb66ab4) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/2398bceb8cc3325989feb7fd19e1de2b20e6df62f854ec5b3591a53b69012b16) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/8ae606cd39dc956159efda095c1d1f2cd0835e99111623b7049d1da14d37140d) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/4e3f9a330a58c366d13843d80d613dd216ba474e1746318abdf5bc2ae8023b2e) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/1f724d8b9aa7c02d80fa549be5e739dbc4397638f74755852b923e1320a699ab) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/f96a6181b0f5968ddfb2f6e43c49d0a44e6ff4f3058fdf44540061b3c95d6d09) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/9e3f800377826048073bf96c80243689ccb82f082316ba55769c916067a9548e) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/a7d7bc8878415db0a82a82ba4d50494f7c118222e6e31de432cfbe8fd6f90508) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/f0561baa749241f553f6af6a55354bcc2c8789dbe7fd033414d85bff6efb6395) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/abeff46ee202e4aa9913dc970f2fc4ed614c799c30f664d8478ad70c9b97e544) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/76831786e1ff0dc9d72e33071d60b742233cb60be55c82a1230d9e54d8679fc4) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/e8ad941382aab98f92986763902af35b0ef1e31a97b5cc7a98041fe9ca981e74) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/1f6fadae29eec327d4e6acc57c1c3c941167932247e76504271cb29336ff0e21) |
| Routing on a revoked old attestation | A newer reserves report revokes the old one | [tx](https://stellar.expert/explorer/testnet/tx/83dbfff56595960d0acf98f00af436eb70625c7bee08dc59a96791b57979a086) |
| Splitting routes past the attested total | One attestation covers a proved total cap across split routes | [tx](https://stellar.expert/explorer/testnet/tx/a9453f6b4c36e8a2992edfda1afc4bccac732c1396703745183cae9940dd7c0b) |
| Reserves moved after attestation | The reserve account no longer holds enough, priced by the fresh USDC/USD peg readings, to cover the attested cap at its signed ratio | [tx](https://stellar.expert/explorer/testnet/tx/c4c77da8f23faa3842b9ba5270184ad7a93d50d2c029c40189aa232a296ae050) |
| A signature made for another router | Signatures are bound to this network and router | [tx](https://stellar.expert/explorer/testnet/tx/e36a2bf4e0991e7a7fd9946be0f6b5124f51bf7ad8704a1af0939b7afeb311ef) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CD2J2PYG5D52URPFFPO6GOFV67XSXBCB3OFIT7EAG4IXSFAWESBPK6N3` |
| Oracle quorum (Stellar testnet) | `CC6D6DF3HJLC7X4D7LKFYAISGN7IZW54FBVQVIPADGKCAJAO6VEVCZPD` |
| Router (Stellar testnet) | `CBUVKX3PVYM7ODXL7CHXIRRGEIXZ724FOOWHQGLICFORP3HGZXNEFMIL` |
| Axelar adapter (Stellar testnet) | `CCP6NTJ4EIXI3VK2GE2LPLOOGWOBAESNYDLXLN3QF36V7LO3HUJP7Q3D` |
| LayerZero adapter (Stellar testnet) | `CARROCHKYDQ2YYPUGEYG4MWNSNWCABU62WVNP5OXEGS35R6KF6NE3MVE` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CDHREAEU2XLNBH3TLXK4A3LBNMVUFZHJZAEVEFW3L22PUVUAEI32ULJV` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x32Ea93c58319a26D2aB26A91C4FB6FEa22266004` |
| Position verifier (Base Sepolia) | `0xB8d8156DE7865E8806314044F06800822D5cd4A6` |
| Axelar receiver (Base Sepolia) | `0x7c2278c5A6bBa2DBBa96924cC9dEdb7dAb1dd132` |
| LayerZero receiver (Arbitrum Sepolia) | `0xE4CAe3e59FAc80a0e6Bcb9FdCE9a6de1e80Edc8a` |
| Matrix vault (Base Sepolia, test deployment) | `0x66BEaA2188dFc4538fb1d1C99cc3D21043710DFd` |

## Fees on the headline route: 1 USDC becomes 0.94 USDC

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| Circle CCTP forwarding fee, taken from the minted amount | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0x4D5205480996B93d2307Fa72BaC54048B1E9065e` (Circle forwarding relayer, from the mint transaction) |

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
