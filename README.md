# Scrub

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Scrub is a CCTP-settled, proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. On-chain gates must pass before USDC burns through Circle CCTP on Stellar and mints into a vault on Base Sepolia, where it is supplied to Aave v3 and interest accrues (read-back below).

Live dashboard: https://devshaydez.github.io/scrub/dashboard/ (four gates, headline route with explorer links, attack lab; reads `deployments.json`).

Built on Stellar's own primitives: Soroban's native ML-DSA-65 signature verification (CAP-87, Protocol 30, mainnet activated 23 Nov 2026), BN254 host functions for on-chain Groth16 proof verification (CAP-74, Protocol 25, mainnet 22 Jan 2026), and Circle CCTP on Stellar (mainnet support added May 2026, [Circle release notes](https://developers.circle.com/release-notes/cctp-2026)). Dates: [Stellar software versions](https://developers.stellar.org/docs/networks/software-versions).

## 30-second judge path

Copy-paste evidence, no keys and no env overrides needed:

```text
Router (Stellar testnet):    CBAVHOA3ZDQKNSBQBLTM3UPLXKGNEWZXXFWQY6CF4YPSHCITGB4N7QML
Quorum (Stellar testnet):    CDOBMDWF4CC3VHHEW77VHYDO5ZHIBPZ7LDFRYLIL4XMXMT4XFRJJMSUG
Attestor registry:           CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH
Vault (Base Sepolia):        0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A
Attest tx:  https://stellar.expert/explorer/testnet/tx/be0e8ca9f59f3bdfbd43f14e4e2683676ddc908fcd11ad116299afe86b285006
Route tx:   https://stellar.expert/explorer/testnet/tx/b388578cb71685d2c78b3702a38581ec7d551c48200f34758ee975e1eb7750db
Mint tx:    https://sepolia.basescan.org/tx/0xefeeeb2effc9cc574fba83715944661863db8408b89b5b49bdedbff56e1fc644
Credit tx:  https://sepolia.basescan.org/tx/0x86e68c24d3d424592914be66965b38a7bcffa311e7cb80e690f7d529616e661f
Supply tx:  https://sepolia.basescan.org/tx/0xfc96e8f13ed6030b79f51368cfbe947ded374d86eda656278d1fa843e265a6a9
Route ID:   0x93bbfdd1d68390e054e95c4b842ea3b9858cc46685e5c0ad62f36109c3f1f44d (same ID for burn, mint, credit, supply)
Verify:     git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

`verify` uses public RPC only, needs no keys and no funds, and prints one pass or fail per check. The heavy toolchain (Rust, stellar-cli, circom) is only for a full rebuild, at the bottom of this README.

## Who it is for

a tokenized fund holding BTC-denominated reserves and issuing USDC shares, whose treasurer moves USDC from Stellar, where the fund issues and settles, to a Base yield venue. Today that move waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves.

Scrub makes the transfer itself pass the gates: 2-of-3 attestors threshold-sign the report, a ZK proof shows reserves cover liabilities for that exact report, the primary USDC/USD peg gate checks the asset moving, a BTC/USD quorum checks NAV valuation of non-stablecoin reserves, and the treasurer signs the exact route. Any failure, no burn.

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

The fund pays per route or a basis-point fee. No trustless solvency claim, no customers or traction claimed.

## It works: live on testnet

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 18-19 Dec 2026. Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](ARCHITECTURE.md).

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.1M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/be0e8ca9f59f3bdfbd43f14e4e2683676ddc908fcd11ad116299afe86b285006) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99973, RedStone 0.99977) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/b388578cb71685d2c78b3702a38581ec7d551c48200f34758ee975e1eb7750db) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0xefeeeb2effc9cc574fba83715944661863db8408b89b5b49bdedbff56e1fc644) |
| Credit | 0.94 USDC credited in the headline vault under the same route ID as the burn and mint (`0x93bbfdd1…`, nonce 3): position principal 940,000, shares 939,988, active; totalAssets 7,820,109 -> 8,760,109, totalShares 7,819,997 -> 8,759,985 | [credit tx](https://sepolia.basescan.org/tx/0x86e68c24d3d424592914be66965b38a7bcffa311e7cb80e690f7d529616e661f) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.247% APR. Read back 2026-12-19 07:14 UTC, block 73713136: liquidity index 1.0345212811, totalAssets 8,760,109 vs totalShares 8,759,985 base units. Interest accrues: totalAssets ticked 7,820,099 -> 7,820,100 in five minutes that morning (see note below) | [supply tx](https://sepolia.basescan.org/tx/0xfc96e8f13ed6030b79f51368cfbe947ded374d86eda656278d1fa843e265a6a9) |
| Attack lab | 14 bad routes blocked, each by a named gate (13 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 124 passing: 24 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops, run locally by `make test`; CI runs the same suites on every push | `make test` |

Note: backing at that read-back was 10,640,109 base units (0.94 USDC liquid + 9.70 aToken). The 1,880,000 excess over totalAssets is two earlier 0.94 mints supplied to Aave but not credited, because their route ID was already credited; no shares exist against it. Recorded in `deployments.json` as prior uncredited excess.

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 19 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 07:14:25Z, ledger 6328162 | 07:14:30Z, ledger 6328163 | 5 seconds |
| Burn to mint | 07:14:30Z | 07:14:36Z, Base Sepolia block 73713036 | 6 seconds |
| Mint to credit | 07:14:36Z | 07:14:49Z, block 73713105 | 13 seconds |
| Credit to supply | 07:14:49Z | 07:14:51Z, block 73713113 | 2 seconds |
| Attest to supply, end to end | 07:14:25Z | 07:14:51Z | 26 seconds |

### Fees and yield, headline route

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| CCTP fee (burned minus minted, from `deployments.json`) | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | not recorded in `deployments.json`, stated as unavailable rather than guessed |
| Vault liquid USDC, final read-back | 940,000 base units |
| Supplied to Aave, aToken balance | 9,700,109 base units, 1.2470% APR recorded at read-back |

Withdrawal uses a Groth16 ownership proof and a nullifier: the position
commitment hides which depositor owns which position, amounts and hashes
stay public, and no cooldown is recorded in `deployments.json`. Route
lifecycle (requested, signed, burned, CCTP pending via Circle Iris, minted,
credited, supplied) is shown on the dashboard from the same record; resume
means re-checking Iris by burn tx, never re-burning.

### Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x93bbfdd1…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=3`, `lastRouteId=0x93bbfdd1…`) | [send](https://stellar.expert/explorer/testnet/tx/1d477e709d72c6bf08a69e76297d065a5ed45edd0aeda978f5cdc421af03c9bd), [approve](https://sepolia.basescan.org/tx/0x620edab260a8f67c8c08d1b03f4b9b4b7be94212abd1754b45c6b3f946a8536d), [execute](https://sepolia.basescan.org/tx/0x618f0cdb141c51eb0f4757335c49e4a5c40341dd3259f2c96b0d90c415a95730) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=3`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:93bbfdd1…`) | [send](https://stellar.expert/explorer/testnet/tx/dafd0009c488295d8c7f97ba7c22cf20cf25f178b2c5b358419130343703c092), [delivery](https://sepolia.arbiscan.io/tx/0xf6ac400dd6a0dc2787dda5c8a52ca2aebe391a497e4538bf3d1b8d51d24c0cc0) |

Earlier routes through the pre-peg-gate router (attest, 2 USDC burn [tx](https://stellar.expert/explorer/testnet/tx/1fc6d42cba6a0e5a65904f5aa4a0de5b644ab71df898f07973ca12ff1dc969fe), 1.94 USDC mint into the vault, Aave supply) and the first CCTP route (5 USDC burned, [tx](https://stellar.expert/explorer/testnet/tx/745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de), 10.7M CPU) and its mint ([tx](https://sepolia.basescan.org/tx/0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0)) are recorded in [`deployments.json`](deployments.json) too.

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CBAVHOA3ZDQKNSBQBLTM3UPLXKGNEWZXXFWQY6CF4YPSHCITGB4N7QML),
[quorum](https://stellar.expert/explorer/testnet/contract/CDOBMDWF4CC3VHHEW77VHYDO5ZHIBPZ7LDFRYLIL4XMXMT4XFRJJMSUG),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CCUS4TIBHJ76677IABSB3HBKC7BGK5CPD577EMLLR43XGU3GJ562R6ON),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CBPJ2FDF75KITPMCFQZYQNAFGIEA4G3NYLCVIQHXBTWGJGO52SQFXE42).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A),
[position verifier](https://sepolia.basescan.org/address/0x69314764724E568275f06167F252a4A1D8151f5A).
Every ID and hash is in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Check it yourself

No keys, no funds, about a minute. With Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

`verify` re-checks the deployed router, attestation, route and vault state from public Stellar and Base Sepolia data, one pass or fail per check. `node scripts/check-links.mjs` audits every ID, hash and link in the docs against `deployments.json`. Run `verify` before anything that deploys, because `make deploy-testnet` writes a new `deployments.json`.

## The four gates

A transfer moves only if all four pass, in two transactions. Each gate closes a hole the others leave open.

| Gate | What must be true | Hole it closes |
|---|---|---|
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied together by a Poseidon commitment, without revealing balances | A signed report alone asks you to trust the numbers. A proof alone could be for a different report than the one approved |
| 2. USDC/USD peg gate + NAV valuation quorum | Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price within a deviation band, for funds whose reserves are BTC or other non-stablecoin assets | A depegged stablecoin, or a manipulated or stale reserve valuation, stops the route |
| 3. ML-DSA-65 authorization | A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry), both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 4. Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

The primary price check is the USDC/USD peg gate, because USDC is the asset leaving the treasury: Reflector and RedStone must both read fresh and inside 0.99 to 1.01, failing closed with `PegBroken` #19, while Circle CCTP redeems at par. The BTC/USD quorum is the NAV valuation check for funds holding non-stablecoin reserves: a fund with BTC-denominated reserves issuing USDC shares has a NAV that moves with BTC/USD, so the valuation price the attestors sign into the reserves report is untrusted until at least 2 of 3 oracles agree with it, and disagreement blocks the route by design. BTC/USD is the volatile reserve pair all three free feeds serve; Chainlink has no USDC/USD testnet feed, so it sits in the NAV quorum only.

Oracle-only pricing never proves reserves. Signature-only authorization trusts whoever signed. Proof-only checks never confirm the price or who approved the transfer. Scrub requires all of them.

## Attack lab

Fourteen bad routes are documented below: `make attack` runs thirteen of them against the live testnet contracts, and the duplicate attestor signer row is proven by its submitted failed transaction in the evidence matrix. The production peg gate passing on live Reflector and RedStone readings is proven inside the production route transaction above; the depeg row below uses a clearly labeled test reader, because live USDC did not depeg. The USDC/USD peg gate is the primary price check on the asset moving; the BTC/USD quorum checks the NAV valuation of non-stablecoin reserves, and disagreement blocks the route by design.

| Bad route | Blocked by | Result |
|---|---|---|
| Reserves below liabilities | Reserves circuit | No valid proof can be generated (circuit assertion fails at proving time) |
| Proof for a different report | Commitment binding | `CommitmentMismatch` #3 |
| Valuation no oracle agrees with | Oracle quorum | `QuorumFailed` #4 |
| Stale oracle readings | Oracle staleness limit | `StaleOracle` #5 |
| Flipped bit in treasurer signature | ML-DSA-65 verify | Host trap. Expected behaviour: CAP-87 `ml_dsa_65_verify` panics on a bad signature like `ed25519_verify`, so there is deliberately no contract error code for it, distinct from the numbered codes above |
| Replayed nonce | Replay protection | `NonceUsed` #6 |
| Expired authorization | Expiry check | `Expired` #7 |
| Amount over the cap | Policy limit | `PolicyLimit` #8 |
| Route while paused | Circuit breaker | `Paused` #9 |
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/dddc0ca071b26f31ec083c705d64efdda5ebf13f65a8c127e02658d29f23f392) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |

## Evidence matrix

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, and the depeg row with `node scripts/depeg-test-reader.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [0c5ae696a6…](https://stellar.expert/explorer/testnet/tx/0c5ae696a699d916c9d47d6c05c0e5f3b4e2c288c8c03ebf8632c6378cf9df67) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [1ecdd837fd…](https://stellar.expert/explorer/testnet/tx/1ecdd837fd46cfd582a626c276626b52298a11d8f90160d49fb6fd24cdda875f) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| attest bad valuation (setup) | PASS | [9c9b08b2bd…](https://stellar.expert/explorer/testnet/tx/9c9b08b2bd9e6162b35bb822d72e4ee63e0004ec67f10b24c5d36c0cb1df3f66) | attestation stored; route must fail quorum |
| stale oracle readings | BLOCKED | [7e58b5eb90…](https://stellar.expert/explorer/testnet/tx/7e58b5eb9013b7d49d6c4fa898e7d388081a4e53de7423a249572bdce7bb5b66) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [fb69e10d9e…](https://stellar.expert/explorer/testnet/tx/fb69e10d9e7300693f5f68b81dbf14b38ad91e6d8124506bc9aea35b5a6c95a7) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [6197cb005d…](https://stellar.expert/explorer/testnet/tx/6197cb005d35f4a871085715de8061dad28df7baa5ebee840cab1a38d573ff44) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [95425df719…](https://stellar.expert/explorer/testnet/tx/95425df719386af86b8ac76703441d935c27e91956129e45e9e4f6df93af7785) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [8a5bcc9fa8…](https://stellar.expert/explorer/testnet/tx/8a5bcc9fa83808a3c91e26a8e0d5c3484964c7bf6d4c455de29e2858007a0e3b) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [f0b0c72f8a…](https://stellar.expert/explorer/testnet/tx/f0b0c72f8a3a592d791fcb8be4baa1057fbb0a72d1a6735d179b4a96149c60cb) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [1e66f66fde…](https://stellar.expert/explorer/testnet/tx/1e66f66fde32052acd36468db7236f64f7bb2d58a81f87fa3af1a620d0e91d5c) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [d5a90d2d6f…](https://stellar.expert/explorer/testnet/tx/d5a90d2d6fb13ed05955ab5dcbe641f031d5f4dbf49d3ebb673adf932cd6ff94) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [117d29a4ce…](https://stellar.expert/explorer/testnet/tx/117d29a4ce8c04aa8dcf6c68df47d91033554cef67ad4ff9ceb16a2cb8099c66) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [3356f9c95d…](https://stellar.expert/explorer/testnet/tx/3356f9c95d4f301d63752da6ac755434312a006f0710e6da0470576359026baa) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| valuation no oracle agrees with | BLOCKED | [2ef1b96162…](https://stellar.expert/explorer/testnet/tx/2ef1b96162f5332e1d9064942b34dc2a5909e2b7510dda83e597e5f5a5e2de12) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| only one attestor signature | BLOCKED | [cbae83a18d…](https://stellar.expert/explorer/testnet/tx/cbae83a18d88370f1a91a7b0c9fc68dabd15f8f8e5b6defd28bb93dc3074e2aa) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [9d6417deca…](https://stellar.expert/explorer/testnet/tx/9d6417deca2293c79058d6dbc1950fb515d944251e65846f2d15fe321d2fc8f2) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [db76d0cf79…](https://stellar.expert/explorer/testnet/tx/db76d0cf7958459a872cfa9a25a78a8e09b543a77b6f9e763da81fd76eb28841) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| USDC depeg 0.95 (test reader) | BLOCKED | [dddc0ca071…](https://stellar.expert/explorer/testnet/tx/dddc0ca071b26f31ec083c705d64efdda5ebf13f65a8c127e02658d29f23f392) | PegBroken #19 via labeled test peg reader CDC2B6G3GD5RPADTUI46X7SGNLILARUN2JSUXW7KQSKX3PW3XHHB66UQ returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| axelar unapproved execution | BLOCKED | [0xfcfd73c2…](https://sepolia.basescan.org/tx/0xfcfd73c2741d6249f0610bd8a00372785485996d9787783147a030a0099ff364) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0xecbc1e67…](https://sepolia.arbiscan.io/tx/0xecbc1e674d6b17922bf29d02a7c15c693b72c83590c310aedc0e6f7326fc6d2c) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x2295106c…](https://sepolia.basescan.org/tx/0x2295106c456a9ae27397f7759e41c620d373fd7c56b06d16521128f6f2a6c5e9) | ScrubVaultV2 0x8F5Adc3517b4045d3Ae9d832092D2c032EF1bABE |
| vault credit position | PASS | [0x6f6f0f73…](https://sepolia.basescan.org/tx/0x6f6f0f732a2af37dba33f456f4c0f661d152861f6cd11c800ebacd83b1f894fe) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0x3a78fc37…](https://sepolia.basescan.org/tx/0x3a78fc37d121cd2879cfedfb19e4019bd17fe130c1a1ff54a61b11239517b245) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0xdb14c0cc…](https://sepolia.basescan.org/tx/0xdb14c0cc01800da106717b6c7a66588826880046e78190559877988b393769cc) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0x6fa99d84…](https://sepolia.basescan.org/tx/0x6fa99d841f7bb50d86efa722818e093d822585cc3af13000b4247613980729b7) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 8,760,109 vs totalShares 8,759,985 after headline credit+supply on 2026-12-19, aToken 9,700,109, liquidity index 1.0345212811, 1.247% APR; earlier tick 7,820,099 -> 7,820,100 in five minutes |
| attest valid 2-of-3 | PASS | [be0e8ca9f5…](https://stellar.expert/explorer/testnet/tx/be0e8ca9f59f3bdfbd43f14e4e2683676ddc908fcd11ad116299afe86b285006) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 8, CPU 38.1M |
| valuation quorum + peg gate pass | PASS | [b388578cb7…](https://stellar.expert/explorer/testnet/tx/b388578cb71685d2c78b3702a38581ec7d551c48200f34758ee975e1eb7750db) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [b388578cb7…](https://stellar.expert/explorer/testnet/tx/b388578cb71685d2c78b3702a38581ec7d551c48200f34758ee975e1eb7750db) | 1 USDC burned on Stellar after all gates, nonce 3, route ID 93bbfdd1… |
| CCTP mint into vault | PASS | [0xefeeeb2e…](https://sepolia.basescan.org/tx/0xefeeeb2effc9cc574fba83715944661863db8408b89b5b49bdedbff56e1fc644) | 0.94 USDC minted directly into headline ScrubVaultV2 |
| vault credit headline route | PASS | [0x86e68c24…](https://sepolia.basescan.org/tx/0x86e68c24d3d424592914be66965b38a7bcffa311e7cb80e690f7d529616e661f) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 939988 active |
| Aave supply | PASS | [0xfc96e8f1…](https://sepolia.basescan.org/tx/0xfc96e8f13ed6030b79f51368cfbe947ded374d86eda656278d1fa843e265a6a9) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [1d477e709d…](https://stellar.expert/explorer/testnet/tx/1d477e709d72c6bf08a69e76297d065a5ed45edd0aeda978f5cdc421af03c9bd) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0x620edab2…](https://sepolia.basescan.org/tx/0x620edab260a8f67c8c08d1b03f4b9b4b7be94212abd1754b45c6b3f946a8536d) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0x618f0cdb…](https://sepolia.basescan.org/tx/0x618f0cdb141c51eb0f4757335c49e4a5c40341dd3259f2c96b0d90c415a95730) | executed on receiver, executedCount=3, lastRouteId=0x93bbfdd1… |
| layerzero send | PASS | [dafd0009c4…](https://stellar.expert/explorer/testnet/tx/dafd0009c488295d8c7f97ba7c22cf20cf25f178b2c5b358419130343703c092) | headline route ID EndpointV2 send, nonce 3 |
| layerzero deliver | PASS | [0xf6ac400d…](https://sepolia.arbiscan.io/tx/0xf6ac400dd6a0dc2787dda5c8a52ca2aebe391a497e4538bf3d1b8d51d24c0cc0) | delivered to Arbitrum Sepolia receiver, receivedCount=3 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). The Axelar adapter sends a GMP message carrying the route ID through the real Axelar gateway to a receiver contract that validates gateway approval and records execution. The LayerZero adapter sends through the real EndpointV2 with an explicit DVN and executor configuration, delivered to a receiver on Arbitrum Sepolia. Axelar and LayerZero are the messaging trail, CCTP is the settlement trail, on different destination chains only because Base Sepolia has no LayerZero receive library for Stellar EID 40600; in production both trails land on the same chain once that library exists. No tokens move over Axelar or LayerZero.

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Scope: what is real and what is not claimed

**Real, proven by the transactions above:**
the ZK reserves proof, the 2-of-3 attestor threshold, the 2-of-3 valuation quorum, the USDC/USD peg gate, ML-DSA-65 authorization, policy limits and circuit breaker, the CCTP burn and direct mint into the vault, share accounting, commitment positions with nullifier withdrawal, Aave v3 supply with interest accruing (read-back above). Axelar and LayerZero messaging are audit-trail extras, proven in their section above, not settlement.

Notes that are facts, not caveats on the above: Aave yield comes from its legacy Base Sepolia market because that is the market listing Circle USDC; its current market lists a faucet token and cannot take CCTP-minted USDC. LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum ([details](STATUS.md)). The live quorum is exactly Reflector, RedStone and Chainlink for valuation, plus Reflector and RedStone for the peg gate. An unavailable oracle counts as no reading, never as agreement. The first CCTP mint landed in a placeholder address before the vault existed and was moved in afterwards; later routes minted directly into the vault.

**Not claimed:**
- Quantum-private. ML-DSA-65 gives post-quantum authentication, but Groth16 on BN254 is not post-quantum, so balance privacy would not survive a large quantum computer.
- Private yield. Positions are commitment-based, but amounts and hashes are public.
- That balances are true on any chain. The proof shows the attestors' stated balances cover liabilities, which is why attestors are registered, threshold-sign the report, and one compromised attestor cannot move funds alone.
- Mainnet readiness, an audit, or a production trusted setup. The setup ceremony is hackathon-grade, disclosed with a production multi-party ceremony plan in [circuits/README.md](circuits/README.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

Known limits in the deployed contracts, stated plainly: the treasurer signature does not bind the rail choice and the attestor signature does not bind `min_ratio_bps`; distinct attestors are admin-registered, so distinctness is an admin-trust assumption (one operator could hold multiple IDs); the admin can change quorum limits without on-chain bounds; core contracts do not extend their own TTL; Groth16 G2/IC points are not fully checked on-chain; mock-rails remains wired as a local rail option and the spike contract is deployed by the deploy script. Fixing these needs a redeploy, which would rewrite every recorded hash, so they are disclosed here instead of silently changed. The run-your-own deploy path is incomplete and `make demo` ends at the mock rail; the proven path is the recorded headline route and `scripts/demo.mjs`.

Everything runs on free resources: friendbot XLM, testnet USDC bought on SDEX, free oracle reads and testnet ETH.

## Run your own deployment

Prerequisites, pinned: Rust 1.100.1 (`rust-toolchain.toml`, wasm32v1-none), stellar-cli 30.1.0, Node 24 (`.nvmrc`), circom 2.2.3 (only to rebuild circuits). Proving keys, witness wasm files and the design PDF are committed as real binaries; clone and run, no decode step. CI runs the same suites on every push.

```sh
cd cli && npm ci && cd ../circuits && npm ci && cd ../evm && npm ci && cd ../scripts && npm ci && cd ..
node cli/bin/scrub.js keygen --role attestor
node cli/bin/scrub.js keygen --role treasurer
make circuits        # compile circuits, trusted setup, proofs, negative tests
make build           # Soroban contracts to wasm
make test            # contract, CLI, circuit, EVM and ops tests, plus check-links
make deploy-testnet  # deploy to Stellar testnet (mock-rails test-only: node scripts/deploy.mjs --with-mock-rails), rewrites deployments.json
make demo            # proven CCTP route path (scripts/demo.mjs route-cctp; router must be funded)
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

The evidence table above points at the recorded deployment, which stays in git history after you redeploy.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling (a local hash-chain transcript, not a trusted-setup ceremony); independent audit, independent ceremony contributors and SSO remain roadmap.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, mock-rails (local rail-selection adapter for tests), test-peg-reader (test only), spike, common.
- `ARCHITECTURE.md` Contracts, gate flow, rails, trust boundaries, data contract.
- `circuits/` Circom reserves and position circuits, setup, proof helpers.
- `cli/` Scrub CLI: keygen, verify, attack. The proven submission path is `scripts/demo.mjs`.
- `dashboard/` Static dashboard over `deployments.json`: gate matrix, route history, attack lab results.
- `evm/` ScrubVaultV2 on Base Sepolia with Aave v3 supply, Groth16 position verifier, Axelar and LayerZero receivers.
- `ops/` Audit packet export (`node ops/audit-packet.mjs [--csv]`), signer service, indexer snapshot reader, alert checks over recorded data, ceremony transcript tooling.
- `scripts/` Deploy, demo, attack, Axelar and LayerZero send, link audit.
- `STATUS.md` Full status record with IDs and hashes.
- `deployments.json` Machine-readable record of the headline route, contracts, evidence matrix and recorded results; some early historical hashes live only in STATUS.md (check-links lists them as INFO).

MIT licensed, see [LICENSE](LICENSE). This repo was created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
