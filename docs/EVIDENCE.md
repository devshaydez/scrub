# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 24 Dec 2026, on a fresh redeployment after the epoch monotonicity and reserve-ratio floor fixes (`EpochReplay` #24, `ReserveRatioTooLow` #25), on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.4M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/0ea818d4d8edeec1055098bd1349bf38adcb309b551bbdd6d03765a8af986e10) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99967, RedStone 0.99978) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 48467.49, RedStone 48559.87, Chainlink 48583.62) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/9ef5780e98c811572bc25e91a2bf232674483e92a39c030b55a5d4803d64fca1) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0x27020d770aeed616098759d50c5f790d0b893d583e333c01d31faa3220165c91) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x82887420…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0x170230baa62a356f4bd2a201e4f3c4794a81f720f89f4a0101bdb11fb8cc04d6) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2476% APR; accrual read back 2026-12-24 21:35 UTC, block 76131198 | [supply tx](https://sepolia.basescan.org/tx/0x15ff3e57f110f325e1efcf5bdd6ada2ef4161fe5ae1ab26a294957d88e0d7cac) |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 130 passing: 30 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 24 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 21:23:14Z, ledger 6424747 | 21:23:19Z, ledger 6424748 | 5 seconds |
| Burn to mint | 21:23:19Z | 21:23:26Z, Base Sepolia block 76127689 | 7 seconds |
| Mint to credit | 21:23:26Z | 21:23:40Z, block 76127757 | 14 seconds |
| Credit to supply | 21:23:40Z | 21:23:45Z, block 76127783 | 5 seconds |
| Attest to supply, end to end | 21:23:14Z | 21:23:45Z | 31 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ),
[quorum](https://stellar.expert/explorer/testnet/contract/CAJDBQCAHHWX7JMNGDRM7EIOLRFPDTDCYZ7A5J42BEBXPLDEBDL7HTAP),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CAF2PVJUH6WS5TAK2I65XYCF63BUJ7P6E3BERUR4RVTQOGDTPYWZS4PQ),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CBQITYQVCQGK6KYBEGOMSJDS5JZ6ZM6ICIXZGNN4E6AJMLOAZHECPVX7),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CCPRV3JL6EHRRW6NOZGZBNU4PDK4LTVWXLGYUCVC73K4ROQXXWSHVCTS).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x24E10ae6667b4FF9087F1415ee4E548Ad6207b82),
[position verifier](https://sepolia.basescan.org/address/0x43ac466033843Bfb5678Fa855EF6575fa8f1Ace0).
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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/8127ff2d47486643c4651a26dfa2dd0f0da55fbfd82254b50124a98fc411dcf6) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/5f6d021f2aa41c26dbe841737833dcff3b88ee4fbbfdb0f689c321a707352fb2) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/bc6bef61315149cbe679b799462bc3076cf4a170bf4e7e39b1adc6a3c556e4d9) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/e4597c0a0b899d9bada09310e2ee507bc623da7ab348cb35dd7c436a5c51a670) |

## Evidence matrix

41 rows: 17 PASS, 24 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, and the depeg row with `node scripts/depeg-test-reader.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [4f2ef19ec1…](https://stellar.expert/explorer/testnet/tx/4f2ef19ec1bb9c0f97990aa1c3948a86df54fa5e85d10b67d11cad21459f5df5) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [44cd5cb222…](https://stellar.expert/explorer/testnet/tx/44cd5cb2228735d387a39bca8e1b84652e8723f1ce0bf4cfb70f6d2ebcf9bbc9) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [6bc25808eb…](https://stellar.expert/explorer/testnet/tx/6bc25808ebd5c2279f99acc6c3c1fd34b119aea8322a82bb9a7ae0f765032f69) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [807a0e6ed1…](https://stellar.expert/explorer/testnet/tx/807a0e6ed100db5c45e30bb274535cdccb242d8602fd1a031612925571b502ad) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [eb6ba3b9a2…](https://stellar.expert/explorer/testnet/tx/eb6ba3b9a2cce66d7fd71441e1d621160fea3470253c7ea9a693d708e0a125e1) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [627cef1dff…](https://stellar.expert/explorer/testnet/tx/627cef1dff3b0eeb4d95ddb709fa054cb65fc43136f68b6b0c80a82695dc7b97) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [afe6395218…](https://stellar.expert/explorer/testnet/tx/afe63952188ed0e171b335d166b6eaf1f673a59252ba4fce85d22429e6065be8) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [a8704a42c6…](https://stellar.expert/explorer/testnet/tx/a8704a42c632d39b09e431c8f34f20632dac77e8a15193082e90efda3ccf3c32) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [52618acb21…](https://stellar.expert/explorer/testnet/tx/52618acb2168496fff4b06d34125b6265cc829267fd3171961a40021800137e3) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [4baaf9f8ae…](https://stellar.expert/explorer/testnet/tx/4baaf9f8ae2520ccd80d6f4b06eac9226e22b5dfd847be49869533e58b63afc2) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [6aeab46db6…](https://stellar.expert/explorer/testnet/tx/6aeab46db625836fcf9d2bf16cf006852c6e7361f1b5cbaf6a4913b0eab79067) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [bf494b5f48…](https://stellar.expert/explorer/testnet/tx/bf494b5f48f38c18b025adbd26ba01b1cf733ac1c1ebf0d05d037ca14d40dfcb) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [43451ab61f…](https://stellar.expert/explorer/testnet/tx/43451ab61fc144de4e9928ea80bbf928186e55c7b01f0dfa5084331fbd5f2074) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [75304a9c2e…](https://stellar.expert/explorer/testnet/tx/75304a9c2eaa44c9cf61db3c192ed12aae9a838c8f4657e172b1b588e59a07ec) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| non-production rail | BLOCKED | [8a4e8e5163…](https://stellar.expert/explorer/testnet/tx/8a4e8e5163314a26ca68237fec2088ab50e3ebe68401a7450166ff4692de7a13) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [1a5668f663…](https://stellar.expert/explorer/testnet/tx/1a5668f663c153d170f4f67383bae21be6d495853ff77d53e3f491ea955d705e) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [5f6d021f2a…](https://stellar.expert/explorer/testnet/tx/5f6d021f2aa41c26dbe841737833dcff3b88ee4fbbfdb0f689c321a707352fb2) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [a97a460a75…](https://stellar.expert/explorer/testnet/tx/a97a460a7598725329b5b2fb28c1212532e945876773932b69d464b853213194) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [bc6bef6131…](https://stellar.expert/explorer/testnet/tx/bc6bef61315149cbe679b799462bc3076cf4a170bf4e7e39b1adc6a3c556e4d9) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [e4597c0a0b…](https://stellar.expert/explorer/testnet/tx/e4597c0a0b899d9bada09310e2ee507bc623da7ab348cb35dd7c436a5c51a670) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| USDC depeg 0.95 (test reader) | BLOCKED | [8127ff2d47…](https://stellar.expert/explorer/testnet/tx/8127ff2d47486643c4651a26dfa2dd0f0da55fbfd82254b50124a98fc411dcf6) | PegBroken #19 via labeled test peg reader CCLSKAKBJNXYKT3DYOTSFBNVYELNEVSWQB7Y4DAGAYPB2QFQGJPXAJIR returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| axelar unapproved execution | BLOCKED | [0xd5300c63…](https://sepolia.basescan.org/tx/0xd5300c632760883a12cfeffa971c5b084c7fe185069c66291e58834bcd5c4b06) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0x388ea5a8…](https://sepolia.arbiscan.io/tx/0x388ea5a8a199a884f8397ad7b821cd60b18a9736c92bb95f5f4290828b3d788b) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x940eb3b9…](https://sepolia.basescan.org/tx/0x940eb3b91a95fab292baaf44724f56df3e60e058febe9c0d668a0ffda5319b53) | ScrubVaultV2 0xFE52d915F5B7361B67E8a4135b83c1b3D1227Fc6 |
| vault credit position | PASS | [0x50194bb8…](https://sepolia.basescan.org/tx/0x50194bb8ec2a1d846ad6b319b178b560e69835e3cc75d0aa5d68e2b9e4f6d9d6) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0x05b77a23…](https://sepolia.basescan.org/tx/0x05b77a23d79c8b074bd5fb011141b0831658c4c22e2f5db9857abda8beb98a2d) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0x503faef0…](https://sepolia.basescan.org/tx/0x503faef0c1d125d4eb747c8b223e918b852167a5b65c944ba5e33e26c8809b23) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0x0c2bb16b…](https://sepolia.basescan.org/tx/0x0c2bb16b9efd446661c7fff35d090a2a2062f5a2db8831f36ecd9ae777412de8) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940000 -> 940000 blocks 76131094->76131198 2026-12-24T21:34:46.907Z -> 2026-12-24T21:35:07.577Z, supplyRateRay 12476111570021628710753120 |
| attest valid 2-of-3 | PASS | [0ea818d4d8…](https://stellar.expert/explorer/testnet/tx/0ea818d4d8edeec1055098bd1349bf38adcb309b551bbdd6d03765a8af986e10) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 38.4M |
| valuation quorum + peg gate pass | PASS | [9ef5780e98…](https://stellar.expert/explorer/testnet/tx/9ef5780e98c811572bc25e91a2bf232674483e92a39c030b55a5d4803d64fca1) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [9ef5780e98…](https://stellar.expert/explorer/testnet/tx/9ef5780e98c811572bc25e91a2bf232674483e92a39c030b55a5d4803d64fca1) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 82887420… |
| CCTP mint into vault | PASS | [0x27020d77…](https://sepolia.basescan.org/tx/0x27020d770aeed616098759d50c5f790d0b893d583e333c01d31faa3220165c91) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0x39396b24dc4B170E7A179D28A3c9638A3935fEEc |
| vault credit headline route | PASS | [0x170230ba…](https://sepolia.basescan.org/tx/0x170230baa62a356f4bd2a201e4f3c4794a81f720f89f4a0101bdb11fb8cc04d6) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0x15ff3e57…](https://sepolia.basescan.org/tx/0x15ff3e57f110f325e1efcf5bdd6ada2ef4161fe5ae1ab26a294957d88e0d7cac) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [9429bfc7fc…](https://stellar.expert/explorer/testnet/tx/9429bfc7fc909ec787ea10d07a906bbb982320c1d8424463febde11119afc833) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0xd8515813…](https://sepolia.basescan.org/tx/0xd8515813d65201df4c7af3ab6c516490254a2fcc1e06a20be5decbcca1111c77) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0xac1a15d7…](https://sepolia.basescan.org/tx/0xac1a15d7f26c74e3a6e83983e53153f6efd0a7163352367db7233673aee570a4) | executed on receiver, executedCount=1, lastRouteId=0x82887420… |
| layerzero send | PASS | [d6dffbabfd…](https://stellar.expert/explorer/testnet/tx/d6dffbabfdf4d1a0ae38ec61fa2ba9a2310ec6286dc6a1c07dbacad5b875302a) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0xcad7afdb…](https://sepolia.arbiscan.io/tx/0xcad7afdb38c2cd39570ad817550c607fc855f9b469b984c4af2cc314f833e7a3) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
