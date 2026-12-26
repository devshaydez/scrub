# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 25 Dec 2026, on a fresh redeployment after the contract hygiene round (allowlist TTL extension on route read, attestor overwrite rejected `AttestorExists` #31, treasurer rotation proof-of-possession, two-step `accept_admin`, constructor and cap/fee bounds) on top of admin hardening (timelocked loosening changes with guardian veto, 2-of-2 multisig admin), timelocked recovery (`RecoveryTooEarly` #27), epoch monotonicity and reserve-ratio floor fixes, on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.7M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/8797651d5000cbd00e9a5d5a3ed66640228e1173e14b629cfa543cf932946677) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99970, RedStone 0.99976) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 49487.32, RedStone 49521.48, Chainlink 49548.40) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/7e2f490bfb98f87fe704aab2a9f38a3a04448b7ba6a862c00fe88d1299efe38d) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0x1f26d759deec8b36edb6b6adee34ad25ecccdf7d54a1aae317730504605e31f8) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x82887420…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0xc48de122b818611d68af844b23d5ea8ddda3769f82e1cd91496a59f9556b85af) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2477% APR; accrual read back in the yield row below, totalAssets 940001 | [supply tx](https://sepolia.basescan.org/tx/0x77cc60076c77d457ac37b6c87c32c76f8da6ac0c39fb360cc8e52e08f35025ba) |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 157 passing: 52 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops; property sweeps counted separately, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 25 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 17:09:49Z, ledger 6438986 | 17:09:54Z, ledger 6438987 | 5 seconds |
| Burn to mint | 17:09:54Z | 17:09:59Z, Base Sepolia block 76483655 | 5 seconds |
| Mint to credit | 17:09:59Z | 17:10:15Z, block 76483735 | 16 seconds |
| Credit to supply | 17:10:15Z | 17:10:22Z, block 76483766 | 7 seconds |
| Attest to supply, end to end | 17:09:49Z | 17:10:22Z | 33 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK),
[quorum](https://stellar.expert/explorer/testnet/contract/CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CBOMOH4YCNRF7AP3KQA2UKLWED46PEXTACPVE4ANNLR4SALRQWJEHY6P),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CCFQM7AM3D7LZQ52Y5TXMB4XVVRVEPBRGYE52F35WRYYR5NA2J673ACX),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CBRUPF7D5MZ2DTHTSUDHA3P2JIJILUPFLW4JUQGXOI32LDNJ2OV6NCCY).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x10Fd739A14c8da5F6beA760cB46Eb5F7C2a06ce7),
[position verifier](https://sepolia.basescan.org/address/0xC64f7D97Ba79C3B116F2D0bB0719a68a997AAd06).
Every ID and hash is in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Attack lab

Seventeen bad routes are documented below: `make attack` runs sixteen of them against the live testnet contracts, and the duplicate attestor signer row is proven by its submitted failed transaction in the evidence matrix. The production peg gate passing on live Reflector and RedStone readings is proven inside the production route transaction above; the depeg row below uses a clearly labeled test reader, because live USDC did not depeg. The USDC/USD peg gate is the primary price check on the asset moving; the BTC/USD quorum checks the NAV valuation of non-stablecoin reserves, and disagreement blocks the route by design. Three of these attacks also run live from the evidence site's Developers screen **Break it** button (replayed epoch, forced 0.95 depeg via the labeled test reader, 99.99% reserve ratio), each submitting a failing testnet transaction against the demo sandbox and linking the blocked result; the same screen shows a mainnet panel with a recorded 2026-12-25 Reflector mainnet simulation read (labeled recorded) and a live mainnet ledger health check, no signing or spend, Scrub not deployed on mainnet.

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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/911c14aacd81c40b7b73f2e0498bc72fe1050555d76e00fb633148960d524a96) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/7c09f855e3a8aba1e5dc4b4a3e7ae7135226a4086ebe527a8d6ae38fe2363824) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/dae437be18bbab538fe8d38863cfc832e4dd6fe436967feae108bf532d4bf787) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/6f1856da27b9be6225a370dac8ed0e557436a5e27225f4d9f3ecfd21de694841) |

## Evidence matrix

48 rows: 21 PASS, 27 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, the depeg row with `node scripts/depeg-test-reader.mjs`, and recovery rows with `node scripts/recovery-evidence.mjs`, and admin-hardening rows with `node scripts/admin-evidence.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [247f1bdded5c…](https://stellar.expert/explorer/testnet/tx/247f1bdded5c5fb9d9738549214bdf3afe8fb356418cb20d7e53c579634e6280) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [6b1a502f2c8b…](https://stellar.expert/explorer/testnet/tx/6b1a502f2c8b2e6d31818752fb65331caa2c0957d5edb5bcd27e11facd04aca2) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [e9d331cf5810…](https://stellar.expert/explorer/testnet/tx/e9d331cf5810b9e7b1106a98b7a7c5d0af00d9bc566be191e17bac99f1673098) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [de30440b336a…](https://stellar.expert/explorer/testnet/tx/de30440b336a5990e53aaf01e1c17a95a8b824285d6730222943c46f9a7c8285) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [947d07751690…](https://stellar.expert/explorer/testnet/tx/947d07751690f1eddf1a24bf24937aedc38f0dac45cdbd4aed68f2958508abfa) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [1621ca0b063d…](https://stellar.expert/explorer/testnet/tx/1621ca0b063db9a4df7d5e555a72978120a46e457fbacbbc00a4119cdf6856ba) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [92a64b5ce571…](https://stellar.expert/explorer/testnet/tx/92a64b5ce5715ddf38697dac64c0c9c1c095d1e5238fea9a65c6742a1197d27c) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [4d1d582b4d6c…](https://stellar.expert/explorer/testnet/tx/4d1d582b4d6c95488d5ba159cea87b2794ea8b6d3dc491e358ab241dfbc1ec2b) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [374a0c23da7c…](https://stellar.expert/explorer/testnet/tx/374a0c23da7c35da0f2637f3d174dea66a25ae98f8d75773252f95970a89a7a5) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [2c339927bce0…](https://stellar.expert/explorer/testnet/tx/2c339927bce0cdc4597720604f144783abd8174d8a99b1e18a5591bdc7a4b4c8) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [2a6532cf5ca4…](https://stellar.expert/explorer/testnet/tx/2a6532cf5ca4b05efb367e724ad727b991e92ba75384c92f8011675389f38fab) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [9ee984a4ad9c…](https://stellar.expert/explorer/testnet/tx/9ee984a4ad9c42b6650dbbfd07378266c72fe1d31c5fc15347d02b586847a7c2) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [5488bf076d15…](https://stellar.expert/explorer/testnet/tx/5488bf076d152f26cad2d21a7aeccb597a2549c18e18ffbc45860789da9be503) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [6a2ef506db98…](https://stellar.expert/explorer/testnet/tx/6a2ef506db98ad4e2c47e7f238272319415204e50327ec8f131dff1101698053) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| non-production rail | BLOCKED | [2b9e845a48d6…](https://stellar.expert/explorer/testnet/tx/2b9e845a48d6723027813f98d0d8a906e670d91f61ed2a3a3dfe1c63588ed749) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [10118e84d008…](https://stellar.expert/explorer/testnet/tx/10118e84d0080b6ac034e0c19c620410bda6910bef694631b0941bb8e8614676) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [7c09f855e3a8…](https://stellar.expert/explorer/testnet/tx/7c09f855e3a8aba1e5dc4b4a3e7ae7135226a4086ebe527a8d6ae38fe2363824) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [6371b4f0c32d…](https://stellar.expert/explorer/testnet/tx/6371b4f0c32de0c7f24b0987748a045f98984d2180709dffa5e778a08a971738) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [dae437be18bb…](https://stellar.expert/explorer/testnet/tx/dae437be18bbab538fe8d38863cfc832e4dd6fe436967feae108bf532d4bf787) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [6f1856da27b9…](https://stellar.expert/explorer/testnet/tx/6f1856da27b9be6225a370dac8ed0e557436a5e27225f4d9f3ecfd21de694841) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| USDC depeg 0.95 (test reader) | BLOCKED | [911c14aacd81…](https://stellar.expert/explorer/testnet/tx/911c14aacd81c40b7b73f2e0498bc72fe1050555d76e00fb633148960d524a96) | PegBroken #19 via labeled test peg reader CCUCMCPILEHODFWMMHD4V76CI4BGZP3HUYAM3CL57MDMSRTS5WCAK6LB returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| axelar unapproved execution | BLOCKED | [0xdff31e4230…](https://sepolia.basescan.org/tx/0xdff31e42308f489bffcf5372721554fa07301d7401d01e726d4c92d5b23241c9) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0xd3f8372450…](https://sepolia.arbiscan.io/tx/0xd3f8372450e72f3630cc65493f5edd4c31c50e044c1b7c09b35095093262cda7) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0xf989151ff1…](https://sepolia.basescan.org/tx/0xf989151ff11d0cc95ab9966fe910741cdeef6f90e7196f5b3d6b9c2efbfe0f16) | ScrubVaultV2 0xdCD9498DF86e3Fc5BcCAeAaCCCb2c1d721E550bc |
| vault credit position | PASS | [0x3b6665c2fb…](https://sepolia.basescan.org/tx/0x3b6665c2fbc0d9e139e06158bef30e5e4da72505a9ea79f2c62bfdbd5665c3b4) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0xf10a596a67…](https://sepolia.basescan.org/tx/0xf10a596a679cac4f3300185c0a5d6cb75c1174a9d662778f0eff7f87a9978612) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0xb37bc3cacf…](https://sepolia.basescan.org/tx/0xb37bc3cacfc948fa2fc4d39f4d6220be4ccd5c0d42fbdbdbfafb94d316cc3241) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0x943da8ffcd…](https://sepolia.basescan.org/tx/0x943da8ffcd71dd963253ac1e50d63834a937c00587b6e9641402e142cb79cd88) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940001 -> 940001 blocks 76495404->76495508 2026-12-25T17:49:08.566Z -> 2026-12-25T17:49:29.243Z, supplyRateRay 12476984479057382595996895 |
| recovery propose (timelocked) | PASS | [c626a6c76eea…](https://stellar.expert/explorer/testnet/tx/c626a6c76eea0ad2c69b42edc09fc1aed0bf00cbd9367d63ec87337af795ba18) | proposal 1, 0.1 USDC to deployer, execute_after 1798393679 (48h delay), nothing moved |
| recovery execute before delay | BLOCKED | [96758adc3b15…](https://stellar.expert/explorer/testnet/tx/96758adc3b15981a1d05ec7b5c65e869453a9b7bc0d9c3c443a1a9a41086b656) | RecoveryTooEarly #27 even with valid treasurer signature |
| recovery cancel | PASS | [d49822ee5f8c…](https://stellar.expert/explorer/testnet/tx/d49822ee5f8c02396d635127a7c374685d282fd09c521916874fb07cbb4c2345) | proposal 1 cancelled before execution |
| admin propose treasurer rotation | PASS | [e62b10872840…](https://stellar.expert/explorer/testnet/tx/e62b108728404eb4352570630d7643f6e8734c857b03f1865025b8e4fd4c333a) | proposal 1 by 2-of-2 multisig admin, 48h timelock, nothing changed yet |
| admin execute rotation before delay | BLOCKED | [abe234236983…](https://stellar.expert/explorer/testnet/tx/abe234236983d0b7c6eae9f61edc9d603535c76c3d9077a4a47480248447faaa) | AdminChangeTooEarly #29 |
| guardian veto rotation | PASS | [793f2e927c40…](https://stellar.expert/explorer/testnet/tx/793f2e927c402ab519233859cf8d9eada338e1bb83e4bb39ef16d8ed1b768e99) | separate guardian key vetoed the pending rotation |
| admin execute vetoed rotation | BLOCKED | [385335d7fa34…](https://stellar.expert/explorer/testnet/tx/385335d7fa34f38dfcdc937886c148224d6b9aae65ee8d0208f62b1c45ef855a) | AdminChangeNotFound #28, veto cannot be overridden by admin |
| attest valid 2-of-3 | PASS | [8797651d5000…](https://stellar.expert/explorer/testnet/tx/8797651d5000cbd00e9a5d5a3ed66640228e1173e14b629cfa543cf932946677) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 38.7M |
| valuation quorum + peg gate pass | PASS | [7e2f490bfb98…](https://stellar.expert/explorer/testnet/tx/7e2f490bfb98f87fe704aab2a9f38a3a04448b7ba6a862c00fe88d1299efe38d) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [7e2f490bfb98…](https://stellar.expert/explorer/testnet/tx/7e2f490bfb98f87fe704aab2a9f38a3a04448b7ba6a862c00fe88d1299efe38d) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 82887420… |
| CCTP mint into vault | PASS | [0x1f26d759de…](https://sepolia.basescan.org/tx/0x1f26d759deec8b36edb6b6adee34ad25ecccdf7d54a1aae317730504605e31f8) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0x4D5205480996B93d2307Fa72BaC54048B1E9065e |
| vault credit headline route | PASS | [0xc48de122b8…](https://sepolia.basescan.org/tx/0xc48de122b818611d68af844b23d5ea8ddda3769f82e1cd91496a59f9556b85af) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0x77cc60076c…](https://sepolia.basescan.org/tx/0x77cc60076c77d457ac37b6c87c32c76f8da6ac0c39fb360cc8e52e08f35025ba) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [ba77dcadbe2e…](https://stellar.expert/explorer/testnet/tx/ba77dcadbe2e4020273e8f9875970857ab1269c9b28b3c5ec153d026df4b6e05) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0xbd694b002f…](https://sepolia.basescan.org/tx/0xbd694b002f1290391f4409bca1f071f4efe0104d51e319ebd9d983e099e40e9f) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0x6afcfe21da…](https://sepolia.basescan.org/tx/0x6afcfe21daf9a9a8f3efb948758dddedfcdddc2689898fbdf9db3bcfdb9359fd) | executed on receiver, executedCount=1, lastRouteId=0x82887420… |
| layerzero send | PASS | [c0737b53b7b7…](https://stellar.expert/explorer/testnet/tx/c0737b53b7b78a492c5719d1d817de2445aed3132b1bf0552325785c213926c9) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0x849e3b243b…](https://sepolia.arbiscan.io/tx/0x849e3b243be82b41198b92c4be9d59f5c2a1baca562ce23c778976e95ebe6fd8) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
