# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 25 Dec 2026, on a fresh redeployment after admin hardening (timelocked loosening changes with guardian veto, 2-of-2 multisig admin), timelocked recovery (`RecoveryTooEarly` #27), epoch monotonicity and reserve-ratio floor fixes, on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.7M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/2d47f615d98e779d999e80bf09c522d1e1b64de0431268791a30b4cc4d0f790a) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99977, RedStone 0.99970) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 49305.05, RedStone 49275.18, Chainlink 49279.78) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/96a5d04ad77f11cfff2ea853658b561c4fd059f1bc0b4ff4cc8f222f7e9fd39d) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0xee6c35cbd610b7c14ea569294584199c597a963d686397288d4adfcba46617b1) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x82887420…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0xa60f2f58d3d4c61483032f0025458e92841ab85a336d6cf912aeed77362f906f) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2476% APR; accrual read back in the yield row below, totalAssets 940001 | [supply tx](https://sepolia.basescan.org/tx/0xfbcf8338c3a37c3e764c321fb7f646cf2cbf074a2e39bc60ef69ac3b488ff552) |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 142 passing: 37 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 25 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 04:42:29Z, ledger 6430018 | 04:42:34Z, ledger 6430019 | 5 seconds |
| Burn to mint | 04:42:34Z | 04:42:42Z, Base Sepolia block 76259468 | 8 seconds |
| Mint to credit | 04:42:42Z | 04:42:54Z, block 76259529 | 12 seconds |
| Credit to supply | 04:42:54Z | 04:42:56Z, block 76259538 | 2 seconds |
| Attest to supply, end to end | 04:42:29Z | 04:42:56Z | 27 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CCM3NUDIS3QSJ37XUFCPTRFUW2YCUHIRI5I5F2KD3H7OJ7OOSB7ZV5ZI),
[quorum](https://stellar.expert/explorer/testnet/contract/CBAADQVJJNX2TFODRWCFT3B2PSPWRIF5AQAUWFAJQRWQ3N6USJERW5XV),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CD5LRKC4A5K5WOC4B3L6NHXWRLZAOMILK2PSCOCU3SSB4LUR5Q6J4ARH),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CAV76WP46LQZCKSQBCFYIGD5ZTLS54PCIWATNFJ7UBX5X6EZMCMUXN2W),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CAFPLCHXPIHVKMZUF7YYWV4B2GZDCWOVD6MCLLZEK64BES5RX5XLJ6MS).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x283f481F65BDa9743DB9d9C61c02B2660bf51b71),
[position verifier](https://sepolia.basescan.org/address/0x50c0cc857De8eBd336EaB6e059BeDd65812d5023).
Every ID and hash is in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Attack lab

Seventeen bad routes are documented below: `make attack` runs sixteen of them against the live testnet contracts, and the duplicate attestor signer row is proven by its submitted failed transaction in the evidence matrix. The production peg gate passing on live Reflector and RedStone readings is proven inside the production route transaction above; the depeg row below uses a clearly labeled test reader, because live USDC did not depeg. The USDC/USD peg gate is the primary price check on the asset moving; the BTC/USD quorum checks the NAV valuation of non-stablecoin reserves, and disagreement blocks the route by design.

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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/ca9da14a19efc8f8e6147452f8cbc812fcc8a8612a038997e81d4da9bb9dc747) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/362cddc88ae12b32d8981bcf5983916ffca71c6a9f0d6cfb8d7faa106fa5ee0e) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/f33561f3a3886a79fc031ff993efb44a3a864a0a48c071b5ccfb86fb4e346196) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/ce1fd711475bab0236b7dcdb0310d870811c99334b3483d2dd76f93621458781) |

## Evidence matrix

48 rows: 21 PASS, 27 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, the depeg row with `node scripts/depeg-test-reader.mjs`, and recovery rows with `node scripts/recovery-evidence.mjs`, and admin-hardening rows with `node scripts/admin-evidence.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [5c24c1b005…](https://stellar.expert/explorer/testnet/tx/5c24c1b00541a38a3e666cd839e001a0f6f37240d1795939bbca703dab1dc723) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [d5d6e5b011…](https://stellar.expert/explorer/testnet/tx/d5d6e5b0117874fa8b5413e4466b380e1dfc22566965482187088466dcc14cbf) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [1426818566…](https://stellar.expert/explorer/testnet/tx/1426818566c1a54dd2612ce62b00f37e24129ebb7ef320b336138c503384ffe4) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [1731367a36…](https://stellar.expert/explorer/testnet/tx/1731367a3643d572116219a67f12e84be33694c0114f8c11d970de227056de7e) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [329c962db2…](https://stellar.expert/explorer/testnet/tx/329c962db201461500a46821b5bbbf660f2245d8f07dc40da5fbbe4b679b110e) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [74c06a44e1…](https://stellar.expert/explorer/testnet/tx/74c06a44e1f4b67897593709cf9c6f346fcc19bb7644d25e9d9c8c680af86c7e) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [92c3f416bf…](https://stellar.expert/explorer/testnet/tx/92c3f416bfbd80c4c476f630b5ea823b5e1ed7e331a31baa0d149b3b250b36b8) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [7a35c254f3…](https://stellar.expert/explorer/testnet/tx/7a35c254f378114a370dd8e348db9064d8bf75a4d46095fa8935622670ca623b) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [cd12fe06b2…](https://stellar.expert/explorer/testnet/tx/cd12fe06b2ecaedc4ebaa86d7ee455f31906ca2bcd3c5b0718314c1580bc500d) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [ae726b55e3…](https://stellar.expert/explorer/testnet/tx/ae726b55e3cf2183f2bfe1b77afa3ac48b48d5f75e183911e046751181d190c7) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [9cd35fe6e0…](https://stellar.expert/explorer/testnet/tx/9cd35fe6e0fd92b4acfcb238f0743874d139b4d4f170f595ab4ccdfe5d652497) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [e0736a25dd…](https://stellar.expert/explorer/testnet/tx/e0736a25ddbb5dcad28245d7ebbd0c5cddbe7827f7831a947f0dcdd6b261736e) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [a59c634838…](https://stellar.expert/explorer/testnet/tx/a59c6348388f2957d1b95e1574a416319e519b4fbbb070446db02132fd2edf23) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [e7a074a54f…](https://stellar.expert/explorer/testnet/tx/e7a074a54f84475896ecf5a19059e4d7144f31aa29f80da7cf219bd07b1aeadf) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| non-production rail | BLOCKED | [1eafdad367…](https://stellar.expert/explorer/testnet/tx/1eafdad36750f1c49e325732850e64e18e2e16adb69a9e9ef87939147ed65446) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [2e8049aeb2…](https://stellar.expert/explorer/testnet/tx/2e8049aeb2bb0313ffe671ccc8901bcd13452888f08a43c468a14c4d56607e25) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [362cddc88a…](https://stellar.expert/explorer/testnet/tx/362cddc88ae12b32d8981bcf5983916ffca71c6a9f0d6cfb8d7faa106fa5ee0e) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [f5b0fc681e…](https://stellar.expert/explorer/testnet/tx/f5b0fc681efbfe753e330a174001082b7a2b5ca2edf4754a870cdba388f5c880) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [f33561f3a3…](https://stellar.expert/explorer/testnet/tx/f33561f3a3886a79fc031ff993efb44a3a864a0a48c071b5ccfb86fb4e346196) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [ce1fd71147…](https://stellar.expert/explorer/testnet/tx/ce1fd711475bab0236b7dcdb0310d870811c99334b3483d2dd76f93621458781) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| USDC depeg 0.95 (test reader) | BLOCKED | [ca9da14a19…](https://stellar.expert/explorer/testnet/tx/ca9da14a19efc8f8e6147452f8cbc812fcc8a8612a038997e81d4da9bb9dc747) | PegBroken #19 via labeled test peg reader CCECHWNBHZJREF2TLWZCFXQSEWFQ2BGM2JRF3EO2V2TYI4S63ZCAOEZV returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| axelar unapproved execution | BLOCKED | [0xb15012686d…](https://sepolia.basescan.org/tx/0xb15012686d5b1e0216fa9e85bbdd8418d1e93445a78a1b8cbd24da1680c48409) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0x40b967d8b8…](https://sepolia.arbiscan.io/tx/0x40b967d8b898e6f469d4380882d1cdea12ae2e71950a99140bfea6ac1a8a0d99) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x87c587f597…](https://sepolia.basescan.org/tx/0x87c587f597af0e4949518e9fc34191518285689a4a7a35fb5d4100c4e32671bc) | ScrubVaultV2 0x2b7bDD70C52f2A7A79d0ff0e007a80C0aba6F765 |
| vault credit position | PASS | [0xc8a70eb6a7…](https://sepolia.basescan.org/tx/0xc8a70eb6a7f00c1f747ac7e7269d75027fb921a664bc1c41601ab169fb7d2e95) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0xccd76f3522…](https://sepolia.basescan.org/tx/0xccd76f35221f9856dcecb369b8c052641a68e901ea9796c31f66ec9923e24396) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0xd7bde40e98…](https://sepolia.basescan.org/tx/0xd7bde40e9831a2f7160fadc602e86cde74d7c20fc0d0a7068209769568a9bc19) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0x007dbb0acc…](https://sepolia.basescan.org/tx/0x007dbb0acc74b06e10c06b364078b83ec6dad7349e8e595f19d58e2aaea85754) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940001 -> 940001 blocks 76266467->76266572 2026-12-25T05:06:01.286Z -> 2026-12-25T05:06:22.265Z, supplyRateRay 12476426375567962622796624 |
| recovery propose (timelocked) | PASS | [be6712edec…](https://stellar.expert/explorer/testnet/tx/be6712edecfc32a39c71777d4c02f00a3ba453fd26c6f9afdd730fb50c310a42) | proposal 1, 0.1 USDC to deployer, execute_after 1798348039 (48h delay), nothing moved |
| recovery execute before delay | BLOCKED | [de257437dd…](https://stellar.expert/explorer/testnet/tx/de257437dddbf4b0b103e98dec50456b51bbae24036dd8bc04b1f8ac74a04413) | RecoveryTooEarly #27 even with valid treasurer signature |
| recovery cancel | PASS | [161d360a6d…](https://stellar.expert/explorer/testnet/tx/161d360a6d0f5437329662985e4fb8438ea74a3d1444d3a8ea4884a095e4fcc3) | proposal 1 cancelled before execution |
| admin propose treasurer rotation | PASS | [2e0d729238…](https://stellar.expert/explorer/testnet/tx/2e0d729238e9d5a8adda711c865afed5fb377fe069ce6ce44d7ded7285d0ff4e) | proposal 1 by 2-of-2 multisig admin, 48h timelock, nothing changed yet |
| admin execute rotation before delay | BLOCKED | [b6e3b1122b…](https://stellar.expert/explorer/testnet/tx/b6e3b1122bd5839266a490eb6e881a460e42859c1b93cc7c1f8882efa32a3000) | AdminChangeTooEarly #29 |
| guardian veto rotation | PASS | [5cc052fefb…](https://stellar.expert/explorer/testnet/tx/5cc052fefbec9c3ca229145ea784ef17f4d83d6548dcbc53b479da585e39f49a) | separate guardian key vetoed the pending rotation |
| admin execute vetoed rotation | BLOCKED | [8e6d86f927…](https://stellar.expert/explorer/testnet/tx/8e6d86f927f79739295526cb8dd2a0562d29e1a2d5c880d55db741bc09632031) | AdminChangeNotFound #28, veto cannot be overridden by admin |
| attest valid 2-of-3 | PASS | [2d47f615d9…](https://stellar.expert/explorer/testnet/tx/2d47f615d98e779d999e80bf09c522d1e1b64de0431268791a30b4cc4d0f790a) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 38.7M |
| valuation quorum + peg gate pass | PASS | [96a5d04ad7…](https://stellar.expert/explorer/testnet/tx/96a5d04ad77f11cfff2ea853658b561c4fd059f1bc0b4ff4cc8f222f7e9fd39d) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [96a5d04ad7…](https://stellar.expert/explorer/testnet/tx/96a5d04ad77f11cfff2ea853658b561c4fd059f1bc0b4ff4cc8f222f7e9fd39d) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 82887420… |
| CCTP mint into vault | PASS | [0xee6c35cbd6…](https://sepolia.basescan.org/tx/0xee6c35cbd610b7c14ea569294584199c597a963d686397288d4adfcba46617b1) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0xaa4e98fAED1116034a11526824F2b2460F5a066C |
| vault credit headline route | PASS | [0xa60f2f58d3…](https://sepolia.basescan.org/tx/0xa60f2f58d3d4c61483032f0025458e92841ab85a336d6cf912aeed77362f906f) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0xfbcf8338c3…](https://sepolia.basescan.org/tx/0xfbcf8338c3a37c3e764c321fb7f646cf2cbf074a2e39bc60ef69ac3b488ff552) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [c95a8d6cd9…](https://stellar.expert/explorer/testnet/tx/c95a8d6cd94fb9ba3d8776a40253d91962db0b7fa3ded62cdce2ec0fd7f69dfe) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0x9591ad757f…](https://sepolia.basescan.org/tx/0x9591ad757fa3ef3b45580de48fcf9e879a61f717cc4557686ea897fad75427b9) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0x15ffb0af3e…](https://sepolia.basescan.org/tx/0x15ffb0af3ef95e820b062500df5feefbf8cb1d27bc1820f24b1047bc0401881c) | executed on receiver, executedCount=1, lastRouteId=0x82887420… |
| layerzero send | PASS | [00eee6b9cf…](https://stellar.expert/explorer/testnet/tx/00eee6b9cf46394e16cfb8956b6f069a255965a9d34f3fbd8c171aaf21d671aa) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0xce21e62367…](https://sepolia.arbiscan.io/tx/0xce21e62367d6f89af37e98b0dad32aab2335f7c33bfaa572c85dbbe770c08c14) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
