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
3. **On-chain reserve check.** The router reads the reserve account balance of the reserve token fixed at deploy (labeled SCRUBRES test token on testnet, standing in for reserve assets), prices it by the fresh oracle quorum, and blocks unless it covers the proved total cap at the signed minimum ratio (`ReserveShortfall` #34); reserves moved after attestation block the route, liabilities stay private.
4. **ML-DSA-65 authorization.** A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the exact route, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87).
5. **Policy and circuit breaker.** Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check.

## Evidence: headline route

One route ID for burn, mint, credit and supply: `0x32d366b69f44cec5fc0dfc9d1fba8a861f7639c7488e3f7eaf8a2529cde3a9c7`

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 40.5M of 100M CPU | https://stellar.expert/explorer/testnet/tx/8ff1301cba3b52461bc7bb9624ddac349959d7d584e39efa4ad4825d77262ae4 |
| Peg gate + NAV quorum | USDC/USD peg 2 of 2 in band (Reflector 0.99971, RedStone 0.99977), BTC/USD NAV quorum 3 of 3 fresh and agreeing (Reflector 49124.74, Redstone 49182.52, Chainlink 49158.18) | read inside the route transaction |
| Burn | 1 USDC burned on Stellar after every gate passed | https://stellar.expert/explorer/testnet/tx/296336299da1f987cf54becb918327722d2ded9b34fa25862b8f7e07c60e8f30 |
| Mint | 0.94 USDC minted by Circle directly into the vault | https://sepolia.basescan.org/tx/0xaca112f8c2ea76876e1946d8be72cd54366cabbdf8baf0208ce6054324f4bb7b |
| Credit | 0.94 USDC credited under the same route ID, principal 940,000, shares 940,000, totalAssets 0 -> 940,000 | https://sepolia.basescan.org/tx/0x5bea32fd22968abe24f223854a974bf79190693e0c5cc172112bd9ee4ff4b65d |
| Yield | Supplied to Aave v3, 1.2478% APR; accrual read back 2026-12-28T00:58:15.341Z, totalAssets 940001 | https://sepolia.basescan.org/tx/0x84fb2663c74e1d147f3b67ab4e1ca24167addcdf7836bba49adcf40495771f03 |
| Attack lab | 21 bad routes blocked, each by a named gate (19 in the attack lab, plus duplicate attestor signer and reserve-shortfall in the evidence matrix); evidence matrix 52 rows, 21 PASS, 31 BLOCKED | docs/EVIDENCE.md |
| Tests | 181 passing: 74 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops; property sweeps counted separately | `make test` |

Measured, headline route, 28 Dec 2026 UTC, no estimates: attest to burn 5 seconds, burn to mint 8 seconds, mint to credit 14 seconds, credit to supply 6 seconds, attest to supply 33 seconds end to end. CCTP fee 0.06 USDC; mint gas payer `0xaa4e98fAED1116034a11526824F2b2460F5a066C` (Circle forwarding relayer). Optional audit-trail extras (not core, not settlement): same route ID dispatched over Axelar (executed on Base Sepolia receiver, executedCount=1) and LayerZero (delivered to Arbitrum Sepolia receiver, receivedCount=1); no tokens move over either messaging rail.

Contracts: router `CD5Y75MPYTMQJL6ADSZWFX5AZ5OPXKSPYSHGYGHVEO7ZWLXI32LRTSXG`, quorum `CCUO57V6UPFAKWT6MPDLWU57PJ7V2O3ZSHEIHMA7NOPUK4LJ5JLDCXWC`, attestor registry `CB3YYJV22ARHU5L7PUWFFFONTMROBAVCGLQRJ7X42MBMHELXVBCYUJKR`, vault `0x42eFd1806ABE35f369D32F08faeD16ebE87b4766`.

Check it yourself, no keys, no funds, Node 24:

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
| Proof made for a different report | The proof does not match the signed report | [tx](https://stellar.expert/explorer/testnet/tx/d4ba39a48f0d6e797ea98cf954d6fec26ca6acd03b83165f90f49438b1d5f70e) |
| A valuation no price source agrees with | Independent price sources do not back the stated value | [tx](https://stellar.expert/explorer/testnet/tx/d3a137617b8019666366844813fad35ad8535d4701d2ee235ab01c3ef01d5284) |
| Stale price readings | The prices are too old to trust | [tx](https://stellar.expert/explorer/testnet/tx/d4076a63be566381c12067452c20e7f3e1263aff96cfa17558c9578bc5df9d32) |
| A tampered treasurer signature | The signature does not verify | [tx](https://stellar.expert/explorer/testnet/tx/518dde0704a7a61ea019ebbb3bff1a6ded1c8af75d83c358f3b88c876a61ae21) |
| Replaying an old route | That route number was already used | [tx](https://stellar.expert/explorer/testnet/tx/a5e16663becd9495e339713c7d02d48fbb407c530325fc872c197051b4ee588e) |
| An expired authorization | The treasurer's approval ran out of time | [tx](https://stellar.expert/explorer/testnet/tx/e5cf1c92e6415724067808b6eb521e8f21fcb2b5c0d35e799c09404f351ccae8) |
| An amount over the cap | The transfer is bigger than policy allows | [tx](https://stellar.expert/explorer/testnet/tx/ddc0385fa52c58f6521d51e3cef7c4e8226d5c46951641c36b61898758b163ff) |
| Routing while paused | The emergency pause is on | [tx](https://stellar.expert/explorer/testnet/tx/d48d0b57f828315bb57d4f24631ba18dd4ace0804e2e5327244564c3c1e0c50e) |
| USDC off its peg (test reader at 0.95) | The USDC price is outside the allowed band; clearly labeled test reader, because live USDC did not depeg | [tx](https://stellar.expert/explorer/testnet/tx/0c96ef23ab1855bf022a2efca4f115fcc243d4eb5426dcc963169b569df18302) |
| Only one attestor signature | Two of three attestors must sign | [tx](https://stellar.expert/explorer/testnet/tx/5a4dfac96b8dbaffe0db9c63033150df05e9f0e49fcc44d440950939964b5724) |
| The same attestor signing twice | Signers must be distinct | [tx](https://stellar.expert/explorer/testnet/tx/40ab25b3f99e51b40f460e65466f3b1b5fc6cd1bcdb14ccae70af7b24a197b1b) |
| A destination that is not allowlisted | Policy only allows approved destinations | [tx](https://stellar.expert/explorer/testnet/tx/f06d53edabfe3a2b721151f9e0920b052028400bcbf8516a2234c228ddbee6ec) |
| A vault that is not allowlisted | Policy only allows approved vaults | [tx](https://stellar.expert/explorer/testnet/tx/98726eec9adf5b42d72d61f04377d0b8584f91612fa4a4d28b26f4b3bb9d51dd) |
| A non-production rail | Only the CCTP rail may settle | [tx](https://stellar.expert/explorer/testnet/tx/04675ef10bbbbc6846c7f400fec683499dea73b2517a8a5a6a5fc77a8c474f2e) |
| Replaying an old reserves report | Report epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it | [tx](https://stellar.expert/explorer/testnet/tx/d73445775468a5efb197ca4ff89642bf62f65c09e965a3070a6f2cdca6d42a3d) |
| A reserve ratio below 100 percent | The contract enforces the floor even when signatures and proof are valid | [tx](https://stellar.expert/explorer/testnet/tx/afe24b54261c44cf7456e891c239f2d65c130d2482be3b30ee1e583643e4c6ae) |
| Routing on a revoked old attestation | A newer reserves report revokes the old one | [tx](https://stellar.expert/explorer/testnet/tx/73de9671b33abfeaa55db16d44835fe5069007dcd7e5fccbeee149293f27f07b) |
| Splitting routes past the attested total | One attestation covers a proved total cap across split routes | [tx](https://stellar.expert/explorer/testnet/tx/d2ee1a35bd780f9b1e53d6bccdd6c70ddd639c9713fdc196be72f7e3dc15b845) |
| Reserves moved after attestation | The reserve account no longer holds enough, priced by the oracle quorum, to cover the attested cap at its signed ratio | [tx](https://stellar.expert/explorer/testnet/tx/0b636c999088095b1220a8cb2976c847545c73d727ae53e38a1632ecbacbb790) |
| A signature made for another router | Signatures are bound to this network and router | [tx](https://stellar.expert/explorer/testnet/tx/a60cb5450fec2b4467dbfad9737477d4bf9dc52bcd2bb9ed6401f08f4d64d9f6) |

## Deployed contracts

| Contract | Address |
|---|---|
| Attestor registry (Stellar testnet) | `CB3YYJV22ARHU5L7PUWFFFONTMROBAVCGLQRJ7X42MBMHELXVBCYUJKR` |
| Oracle quorum (Stellar testnet) | `CCUO57V6UPFAKWT6MPDLWU57PJ7V2O3ZSHEIHMA7NOPUK4LJ5JLDCXWC` |
| Router (Stellar testnet) | `CD5Y75MPYTMQJL6ADSZWFX5AZ5OPXKSPYSHGYGHVEO7ZWLXI32LRTSXG` |
| Axelar adapter (Stellar testnet) | `CB6CWCIMTLJBDOETHICQUNHPFHIUPGMDSWSQSUY2QSYWMTJW7O2IAQZQ` |
| LayerZero adapter (Stellar testnet) | `CBT5TPEMKRJ5HMGKURZY3ZO5TPYOOO4IGWXPKHX53YHF5637PVPEHEPQ` |
| Test peg reader (Stellar testnet, TEST ONLY) | `CCDC6IVCD6AAI73CL7XBM3NLFIVVHIHY55CILQ6KPCLLZIJNIZOAT44X` |
| Vault, ScrubVaultV2 (Base Sepolia) | `0x42eFd1806ABE35f369D32F08faeD16ebE87b4766` |
| Position verifier (Base Sepolia) | `0xecE9cbb2Da1084Fb296eF2ba0Ab0fb0Ff75F24A3` |
| Axelar receiver (Base Sepolia) | `0x8E9a6E4813d6574f428E2ef72F577Fc7ba4685c5` |
| LayerZero receiver (Arbitrum Sepolia) | `0x9483B6cFbc8A8f71C01b2b61A9dD5a2C59aAA77B` |
| Matrix vault (Base Sepolia, test deployment) | `0xF7f8604861266495E1b75cC63613117AE6566753` |

## Fees on the headline route: 1 USDC becomes 0.94 USDC

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| Circle CCTP forwarding fee, taken from the minted amount | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0xaa4e98fAED1116034a11526824F2b2460F5a066C` (Circle forwarding relayer, from the mint transaction) |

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
