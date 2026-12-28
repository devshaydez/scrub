# Scrub evidence

Demo video (95 seconds): https://youtu.be/PcMS9LQkHGM

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 28 Dec 2026, on a fresh redeployment with an on-chain reserve check (`ReserveShortfall` #34: reserve account balance of externally issued Circle USDC, priced by the fresh USDC/USD peg readings, must cover `max_total_amount` x `min_ratio` at route time) on top of closing the attestation holes (proved total cap `AttestationCapExceeded` #32, new epoch revokes old `AttestationRevoked` #33, network/router-bound V2 signatures, burn return checked against routeId before credit) on top of the contract hygiene round (allowlist TTL extension on route read, attestor overwrite rejected `AttestorExists` #31, treasurer rotation proof-of-possession, two-step `accept_admin`, constructor and cap/fee bounds) on top of admin hardening (timelocked loosening changes with guardian veto, 2-of-2 multisig admin), timelocked recovery (`RecoveryTooEarly` #27), epoch monotonicity and reserve-ratio floor fixes, on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 40.5M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/177b3627554502a684891f873696a85a86593d4f59c680278a58bf5b2b530a18) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99971, RedStone 0.99977) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 49124.74, Redstone 49182.52, Chainlink 49158.18) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/8d3f818cfd1bed0742ab8eac4fd759bb120d5a5b3d2b4e01cd91f877dffb735a) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0xde4132ba9a96ce0d7b8179430d2c9cc238266b94bd718c2c1ca4300b0885a5bd) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x299039c6…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0x5768ba4c32fc7af5d3c02a10487dff116c99ed3a8dff2022a3e84a652d7c9d2b) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2477% APR; accrual read back in the yield row below, totalAssets 940001 | [supply tx](https://sepolia.basescan.org/tx/0xa8d9332c463f3816d0df8de10fb1a02da2505a3d933104dbe8828d257bbd8927) |
| Attack lab | 21 bad routes blocked, each by a named gate (19 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 185 passing: 74 contract, 22 CLI, 48 circuit, 29 EVM, 12 ops; property sweeps counted separately, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 28 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 08:20:56Z, ledger 6484479 | 08:21:01Z, ledger 6484480 | 5 seconds |
| Burn to mint | 08:21:01Z | 08:21:08Z, Base Sepolia block 77620998 | 7 seconds |
| Mint to credit | 08:21:08Z | 08:21:22Z, block 77621070 | 14 seconds |
| Credit to supply | 08:21:22Z | 08:21:25Z, block 77621082 | 3 seconds |
| Attest to supply, end to end | 08:20:56Z | 08:21:25Z | 29 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CBUVKX3PVYM7ODXL7CHXIRRGEIXZ724FOOWHQGLICFORP3HGZXNEFMIL),
[quorum](https://stellar.expert/explorer/testnet/contract/CC6D6DF3HJLC7X4D7LKFYAISGN7IZW54FBVQVIPADGKCAJAO6VEVCZPD),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CD2J2PYG5D52URPFFPO6GOFV67XSXBCB3OFIT7EAG4IXSFAWESBPK6N3),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CCP6NTJ4EIXI3VK2GE2LPLOOGWOBAESNYDLXLN3QF36V7LO3HUJP7Q3D),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CARROCHKYDQ2YYPUGEYG4MWNSNWCABU62WVNP5OXEGS35R6KF6NE3MVE).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x32Ea93c58319a26D2aB26A91C4FB6FEa22266004),
[position verifier](https://sepolia.basescan.org/address/0xB8d8156DE7865E8806314044F06800822D5cd4A6).
Every ID and hash is in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Attack lab

Twenty-one bad routes are documented below: `make attack` runs nineteen of them against the live testnet contracts, and the duplicate attestor signer and reserve-shortfall rows are proven by submitted failed transactions in the evidence matrix. The production peg gate passing on live Reflector and RedStone readings is proven inside the production route transaction above; the depeg row below uses a clearly labeled test reader, because live USDC did not depeg. The USDC/USD peg gate is the primary price check on the asset moving; the BTC/USD quorum checks the NAV valuation of non-stablecoin reserves, and disagreement blocks the route by design. Three of these attacks also run live from the evidence site's Developers screen **Break it** button (replayed epoch, forced 0.95 depeg via the labeled test reader, 99.99% reserve ratio), each submitting a failing testnet transaction against the demo sandbox and linking the blocked result; the same screen shows a mainnet panel with a recorded 2026-12-26 Reflector mainnet simulation read (labeled recorded) and a live mainnet ledger health check, no signing or spend.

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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/f96a6181b0f5968ddfb2f6e43c49d0a44e6ff4f3058fdf44540061b3c95d6d09) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/a7d7bc8878415db0a82a82ba4d50494f7c118222e6e31de432cfbe8fd6f90508) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/e8ad941382aab98f92986763902af35b0ef1e31a97b5cc7a98041fe9ca981e74) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/1f6fadae29eec327d4e6acc57c1c3c941167932247e76504271cb29336ff0e21) |
| Split routes over the proved total cap | Attestation total cap | `AttestationCapExceeded` #32: the circuit proves `max_total_amount` <= liabilities, the router tracks `routed_total`, and a route past the proved 10 USDC cap failed on a submitted tx: [tx](https://stellar.expert/explorer/testnet/tx/a9453f6b4c36e8a2992edfda1afc4bccac732c1396703745183cae9940dd7c0b) |
| Route on a revoked old epoch | Epoch revocation | `AttestationRevoked` #33: after a newer epoch attested, routing on the old attestation failed on a submitted tx: [tx](https://stellar.expert/explorer/testnet/tx/83dbfff56595960d0acf98f00af436eb70625c7bee08dc59a96791b57979a086) |
| Reserves moved after attestation | On-chain reserve check | `ReserveShortfall` #34: reserve account drained below cap x ratio after attestation, route failed on a submitted tx, then refilled: [tx](https://stellar.expert/explorer/testnet/tx/c4c77da8f23faa3842b9ba5270184ad7a93d50d2c029c40189aa232a296ae050) |
| Report signature for another router | Network/router-bound signatures | ML-DSA-65 host trap (CAP-87) on a submitted tx: signatures bind the Stellar network ID and router address, so a signature made for a different router does not verify here: [tx](https://stellar.expert/explorer/testnet/tx/e36a2bf4e0991e7a7fd9946be0f6b5124f51bf7ad8704a1af0939b7afeb311ef) |

## Evidence matrix

52 rows: 21 PASS, 31 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, the depeg row with `node scripts/depeg-test-reader.mjs`, recovery rows with `node scripts/recovery-evidence.mjs`, admin-hardening rows with `node scripts/admin-evidence.mjs`, and the reserve-shortfall row with `node scripts/reserve-evidence.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [8c299f267e75…](https://stellar.expert/explorer/testnet/tx/8c299f267e758996372360bd6f3f2c93351300e93a51384f61ef8332316da442) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [abbe38d44ba8…](https://stellar.expert/explorer/testnet/tx/abbe38d44ba829c573a5bb84aba71de41c82c129b07d9ad3729f95c58280bb3e) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [9f535fd7c424…](https://stellar.expert/explorer/testnet/tx/9f535fd7c424982f29797760e8897a004af5941a367e845184c8953d57bb4a06) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [e18967829f9c…](https://stellar.expert/explorer/testnet/tx/e18967829f9c71aad7c02ecf7855088d6b232b76877291863bc86af45e1f1c19) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [9ec64832a3de…](https://stellar.expert/explorer/testnet/tx/9ec64832a3de35113576e8abeb238393c43f3cc647e0374f7c213e1df907ad41) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [c6f625f0a402…](https://stellar.expert/explorer/testnet/tx/c6f625f0a4023fd86f8c63e5bcf6141d7d11f9277f0fb24a1ceb31c1ddb66ab4) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [2398bceb8cc3…](https://stellar.expert/explorer/testnet/tx/2398bceb8cc3325989feb7fd19e1de2b20e6df62f854ec5b3591a53b69012b16) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [8ae606cd39dc…](https://stellar.expert/explorer/testnet/tx/8ae606cd39dc956159efda095c1d1f2cd0835e99111623b7049d1da14d37140d) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [4e3f9a330a58…](https://stellar.expert/explorer/testnet/tx/4e3f9a330a58c366d13843d80d613dd216ba474e1746318abdf5bc2ae8023b2e) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [f0561baa7492…](https://stellar.expert/explorer/testnet/tx/f0561baa749241f553f6af6a55354bcc2c8789dbe7fd033414d85bff6efb6395) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [abeff46ee202…](https://stellar.expert/explorer/testnet/tx/abeff46ee202e4aa9913dc970f2fc4ed614c799c30f664d8478ad70c9b97e544) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [1f724d8b9aa7…](https://stellar.expert/explorer/testnet/tx/1f724d8b9aa7c02d80fa549be5e739dbc4397638f74755852b923e1320a699ab) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [8910f1b856fe…](https://stellar.expert/explorer/testnet/tx/8910f1b856feb58078168c328cd4ca1a6447f32ea6ed2ca696c180cb3cecfa02) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [4ebe823c4879…](https://stellar.expert/explorer/testnet/tx/4ebe823c48796b05b42331cbaa019617e8ad4950e48cdab169703f08d5071987) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| route on revoked old epoch | BLOCKED | [83dbfff56595…](https://stellar.expert/explorer/testnet/tx/83dbfff56595960d0acf98f00af436eb70625c7bee08dc59a96791b57979a086) | AttestationRevoked #33 (new epoch revokes old); status=FAILED; HostError: Error(Contract, #33) |
| non-production rail | BLOCKED | [76831786e1ff…](https://stellar.expert/explorer/testnet/tx/76831786e1ff0dc9d72e33071d60b742233cb60be55c82a1230d9e54d8679fc4) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [9e3f80037782…](https://stellar.expert/explorer/testnet/tx/9e3f800377826048073bf96c80243689ccb82f082316ba55769c916067a9548e) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [a7d7bc887841…](https://stellar.expert/explorer/testnet/tx/a7d7bc8878415db0a82a82ba4d50494f7c118222e6e31de432cfbe8fd6f90508) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [7d3c606b07d5…](https://stellar.expert/explorer/testnet/tx/7d3c606b07d5e341cd99fd8d1f1868b70ac2312cefab5d36a6bc126c8312da14) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [e8ad941382aa…](https://stellar.expert/explorer/testnet/tx/e8ad941382aab98f92986763902af35b0ef1e31a97b5cc7a98041fe9ca981e74) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [1f6fadae29ee…](https://stellar.expert/explorer/testnet/tx/1f6fadae29eec327d4e6acc57c1c3c941167932247e76504271cb29336ff0e21) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| amount over attestation total cap | BLOCKED | [a9453f6b4c36…](https://stellar.expert/explorer/testnet/tx/a9453f6b4c36e8a2992edfda1afc4bccac732c1396703745183cae9940dd7c0b) | AttestationCapExceeded #32 (proved 10 USDC total cap); status=FAILED; HostError: Error(Contract, #32) |
| report signature for other router | BLOCKED | [e36a2bf4e099…](https://stellar.expert/explorer/testnet/tx/e36a2bf4e0991e7a7fd9946be0f6b5124f51bf7ad8704a1af0939b7afeb311ef) | ML-DSA-65 host trap CAP-87 (network/router-bound); status=FAILED; HostError: Error(Crypto, InvalidInput) |
| USDC depeg 0.95 (test reader) | BLOCKED | [f96a6181b0f5…](https://stellar.expert/explorer/testnet/tx/f96a6181b0f5968ddfb2f6e43c49d0a44e6ff4f3058fdf44540061b3c95d6d09) | PegBroken #19 via labeled test peg reader CDHREAEU2XLNBH3TLXK4A3LBNMVUFZHJZAEVEFW3L22PUVUAEI32ULJV returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| reserve shortfall | BLOCKED | [c4c77da8f23f…](https://stellar.expert/explorer/testnet/tx/c4c77da8f23faa3842b9ba5270184ad7a93d50d2c029c40189aa232a296ae050) | reserve account drained below cap x ratio after attestation; route refused ReserveShortfall #34, refill recorded |
| admin propose treasurer rotation | PASS | [6f7db2f48373…](https://stellar.expert/explorer/testnet/tx/6f7db2f483735958df6df13fada84c381c98ff1c2f08f7df47b41cecbb72dd69) | proposal 1 by 2-of-2 multisig admin, 48h timelock, nothing changed yet |
| admin execute rotation before delay | BLOCKED | [d751d552742c…](https://stellar.expert/explorer/testnet/tx/d751d552742cf26e84e511254bd4b7746753f2b22f8d82bdbddf4dbf3a865f60) | AdminChangeTooEarly #29 |
| guardian veto rotation | PASS | [08828d063b4d…](https://stellar.expert/explorer/testnet/tx/08828d063b4d80687cc9633053ef9327e343ab02a82728211d3e99f84d358419) | separate guardian key vetoed the pending rotation |
| admin execute vetoed rotation | BLOCKED | [1c6ec7d66062…](https://stellar.expert/explorer/testnet/tx/1c6ec7d66062b568eb7cc523311f1a22d0b85f3ba7d9b6c5023bb8c33aecd07d) | AdminChangeNotFound #28, veto cannot be overridden by admin |
| recovery propose (timelocked) | PASS | [8fb83d073b6a…](https://stellar.expert/explorer/testnet/tx/8fb83d073b6ab1212e209a23e8c941e0d312eb2d7c0b6644580b53cb9515d493) | proposal 1, 0.1 USDC to deployer, execute_after 1798619281 (48h delay), nothing moved |
| recovery execute before delay | BLOCKED | [219e5cc40579…](https://stellar.expert/explorer/testnet/tx/219e5cc405797132337f64e80ebbb1d285c679cbd602fd52f4208c1ef08aa939) | RecoveryTooEarly #27 even with valid treasurer signature |
| recovery cancel | PASS | [4ea9c58091d8…](https://stellar.expert/explorer/testnet/tx/4ea9c58091d852c34cadbf96a5b513cc91f8a04a56a21acd9aac69d971ad3e3d) | proposal 1 cancelled before execution |
| axelar unapproved execution | BLOCKED | [0xf1585901f2…](https://sepolia.basescan.org/tx/0xf1585901f27563f9e370f0a8fa1a6fab17f4d865f5b06bf61a4fab90151aad5e) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0xd45d57e3eb…](https://sepolia.arbiscan.io/tx/0xd45d57e3eb7f3bb043bcd494c367e367519ec632f67267fdc65a301adeecfe39) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x0a20406688…](https://sepolia.basescan.org/tx/0x0a2040668872d8a2350957cf7d3ad66cc191a189a1971acb4aaf485f441307ae) | ScrubVaultV2 0x66BEaA2188dFc4538fb1d1C99cc3D21043710DFd |
| vault credit position | PASS | [0xdc429c3ca4…](https://sepolia.basescan.org/tx/0xdc429c3ca4b7ad39b89bf51f0f65aa0b22aaa5d10740e121c3f827f00459be2c) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0x4c5edbf335…](https://sepolia.basescan.org/tx/0x4c5edbf33580785769680589358b97c5c46d17bf78c77161d307a92efac8f776) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0x24e0ebfe6c…](https://sepolia.basescan.org/tx/0x24e0ebfe6ce6de36dab71526474fea6cda28a10d38db611167004fe49af90144) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0x9ab586c276…](https://sepolia.basescan.org/tx/0x9ab586c27606ac9fae9a8ffd08f169f302bfe903e158ce7acf951172da5520d6) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940001 -> 940001 blocks 77627244->77627349 2026-12-28T08:41:56.854Z -> 2026-12-28T08:42:17.637Z, supplyRateRay 12479881585179069704017434 |
| attest valid 2-of-3 | PASS | [177b36275545…](https://stellar.expert/explorer/testnet/tx/177b3627554502a684891f873696a85a86593d4f59c680278a58bf5b2b530a18) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 40.5M |
| valuation quorum + peg gate pass | PASS | [8d3f818cfd1b…](https://stellar.expert/explorer/testnet/tx/8d3f818cfd1bed0742ab8eac4fd759bb120d5a5b3d2b4e01cd91f877dffb735a) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [8d3f818cfd1b…](https://stellar.expert/explorer/testnet/tx/8d3f818cfd1bed0742ab8eac4fd759bb120d5a5b3d2b4e01cd91f877dffb735a) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 299039c6… |
| CCTP mint into vault | PASS | [0xde4132ba9a…](https://sepolia.basescan.org/tx/0xde4132ba9a96ce0d7b8179430d2c9cc238266b94bd718c2c1ca4300b0885a5bd) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0x4D5205480996B93d2307Fa72BaC54048B1E9065e |
| vault credit headline route | PASS | [0x5768ba4c32…](https://sepolia.basescan.org/tx/0x5768ba4c32fc7af5d3c02a10487dff116c99ed3a8dff2022a3e84a652d7c9d2b) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0xa8d9332c46…](https://sepolia.basescan.org/tx/0xa8d9332c463f3816d0df8de10fb1a02da2505a3d933104dbe8828d257bbd8927) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [f1c5a2d360b9…](https://stellar.expert/explorer/testnet/tx/f1c5a2d360b9a714eb68bacc90ff50fa0b6f74f3d56e18211e4df2ddbbc717ba) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0xd5f68b13de…](https://sepolia.basescan.org/tx/0xd5f68b13ded37a443e54fd1b283f47b46da846731b939c3c5a592094d127664a) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0xfbd9fae1f9…](https://sepolia.basescan.org/tx/0xfbd9fae1f933da46cb77072a3466d30d1ee09c84f370105deae7080b30647101) | executed on receiver, executedCount=1, lastRouteId=0x299039c6… |
| layerzero send | PASS | [ca8212af500d…](https://stellar.expert/explorer/testnet/tx/ca8212af500dff65665de757e3ee9560462a97b86617910ff8a520a8b85d53fd) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0x67afa512a9…](https://sepolia.arbiscan.io/tx/0x67afa512a9e4ae66984bc50a9e03e5754017ab13eb2f43ee6c96540ca202ec3b) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, checks the reserve account still holds enough of the reserve token (externally issued Circle USDC, not a token Scrub mints) priced by the fresh USDC/USD peg readings to cover `max_total_amount` x `min_ratio` (`ReserveShortfall` #34), and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
