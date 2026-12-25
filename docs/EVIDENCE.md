# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 25 Dec 2026, on a fresh redeployment after timelocked recovery (`RecoveryTooEarly` #27), epoch monotonicity and reserve-ratio floor fixes, on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.4M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99964, RedStone 0.99970) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 49362.85, RedStone 49298.81, Chainlink 49277.79) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x82887420…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2476% APR; accrual read back 2026-12-25 02:06 UTC, totalAssets 940001 | [supply tx](https://sepolia.basescan.org/tx/0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6) |
| Attack lab | 17 bad routes blocked, each by a named gate (16 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 140 passing: 35 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 25 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 01:43:54Z, ledger 6427875 | 01:43:59Z, ledger 6427876 | 5 seconds |
| Burn to mint | 01:43:59Z | 01:44:05Z, Base Sepolia block 76205881 | 6 seconds |
| Mint to credit | 01:44:05Z | 01:44:20Z, block 76205958 | 15 seconds |
| Credit to supply | 01:44:20Z | 01:44:25Z, block 76205984 | 5 seconds |
| Attest to supply, end to end | 01:43:54Z | 01:44:25Z | 31 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CBJB4GHFWTAOXHVCQMIZIORBD62N4PZ4PALEUKRGVRSZHIK7P3J7SYMX),
[quorum](https://stellar.expert/explorer/testnet/contract/CBSRUN4M5F6Y7DZIFA2CQUCPQ5BOKLJVYJZRGSB5FZOZEFTMBJILDVQD),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CDOQ6QTI23KXPJV3UUBPDQGADPW5IZD3NDURSBTPZUMOHS65DIYGKWJQ),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CAZTYYVB566YRMXPJP2GJRVPTWLL2XDD7RJMW2UCK2QOI23PJ3CYDVPN),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CDLS7TKJ62LAI5HY64FPEOQAEKSEWJPKA4VB5I7HHENBUUROGKWEQWPG).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x5eea9cB26482dFB25DE7815BcD9359f89A1e2f8C),
[position verifier](https://sepolia.basescan.org/address/0xD7cC9AEa935a1158fd675189E7460DA906c2eCb6).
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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/eed63954a1996cf3cd9a0930db6be2494d1b07f59f2e348d59c22b4228e2ec38) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/5efb0c8c7899dd5edf53c45f62d7fce31a2ef99ed9074723c5dfb0b076816bd7) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/197fabfbbe67433e830016fd52473b1d8fa3f7da61288e799c08415b22bd83d6) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/0cf9badee538d3d2743a8b5285a8a90af537efd8445f87b5b24c678af8377108) |

## Evidence matrix

44 rows: 19 PASS, 25 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, the depeg row with `node scripts/depeg-test-reader.mjs`, and recovery rows with `node scripts/recovery-evidence.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [e9ee05db12…](https://stellar.expert/explorer/testnet/tx/e9ee05db129b71a7c5abbc430114676b72f756a442b31564168a1f1195d99c5a) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [7e58808e83…](https://stellar.expert/explorer/testnet/tx/7e58808e8364496bb4c154fd92c1c53c1d7fac4c9e8a8c11f3d69a71dcb1dd88) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [563f9cc5a3…](https://stellar.expert/explorer/testnet/tx/563f9cc5a3eac042aaa8e4c15ca5ac5c7fc5c166802e1dbd9f1c12c0156bc4ae) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [9e848fc6ee…](https://stellar.expert/explorer/testnet/tx/9e848fc6eec000b2e043e352d358cc2a344475e5a0ac0bae23fc3d8b0f0860ce) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [cc49df3933…](https://stellar.expert/explorer/testnet/tx/cc49df39338957c2eab8daac0f771ebd1da737332e90395a607b598bf3cfccc0) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [62e0a50753…](https://stellar.expert/explorer/testnet/tx/62e0a50753602cdb64cd9dddad76ab86ed8311ffa1c76ddd684328659fec7785) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [2fdac8dd07…](https://stellar.expert/explorer/testnet/tx/2fdac8dd0705154dda1e7ff2dd081c237e49b5bb33b00defda1afadb1a7d9c9c) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [0fadd6be67…](https://stellar.expert/explorer/testnet/tx/0fadd6be67cb26ef4ac2c0bb4563b5e574933aef923f6ec0416d7ae3efeee330) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [380cfbbb90…](https://stellar.expert/explorer/testnet/tx/380cfbbb905d9842c67cee578d0ff5ae8f5f117758294697dc9c7607e56a6386) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [ace7964cc7…](https://stellar.expert/explorer/testnet/tx/ace7964cc73fa504b0d772f0f05910f612b5edadaf7be7db2d36e3a9556119e3) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [945091040f…](https://stellar.expert/explorer/testnet/tx/945091040fc81a98692d48748b4a671f8797207b3f9880c3a05117e2df530734) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [567910b409…](https://stellar.expert/explorer/testnet/tx/567910b40954491eb8b4e5e95574a0a0349c767ffe287e2c55b87b89de811e7e) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [fcd2e3a6eb…](https://stellar.expert/explorer/testnet/tx/fcd2e3a6eb25453c656a39d0c36ab3e2886444bbd7b93b42bd94f0a371037e97) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [0adb5425a2…](https://stellar.expert/explorer/testnet/tx/0adb5425a2025fcd384f06278899563c9a8aeb35641eb42cb9cdbbbb7d26f490) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| non-production rail | BLOCKED | [f00111d891…](https://stellar.expert/explorer/testnet/tx/f00111d89118dd0746ef1acb49b029983051744894e3ae82d8a9f43e38e6805f) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [15ab58884f…](https://stellar.expert/explorer/testnet/tx/15ab58884fefbafed38d26c1fbc3aafbc20dcb999d4e0ad23cad97ab90f4e53e) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [5efb0c8c78…](https://stellar.expert/explorer/testnet/tx/5efb0c8c7899dd5edf53c45f62d7fce31a2ef99ed9074723c5dfb0b076816bd7) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [aa14c04ba9…](https://stellar.expert/explorer/testnet/tx/aa14c04ba9f41b411b549480db898a7a60b42062150d523f7ea9bc7f63442eaa) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [197fabfbbe…](https://stellar.expert/explorer/testnet/tx/197fabfbbe67433e830016fd52473b1d8fa3f7da61288e799c08415b22bd83d6) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [0cf9badee5…](https://stellar.expert/explorer/testnet/tx/0cf9badee538d3d2743a8b5285a8a90af537efd8445f87b5b24c678af8377108) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| USDC depeg 0.95 (test reader) | BLOCKED | [eed63954a1…](https://stellar.expert/explorer/testnet/tx/eed63954a1996cf3cd9a0930db6be2494d1b07f59f2e348d59c22b4228e2ec38) | PegBroken #19 via labeled test peg reader CAR6IFOEL62KRHCZIR7THE4VME4M2UYOLX4O7BBBUFXPY2DKTU3HX2S4 returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| axelar unapproved execution | BLOCKED | [0x2d1a4c8d…](https://sepolia.basescan.org/tx/0x2d1a4c8d65d69c9e1e6fc1849e95567f86d06bd1be1f2e401f99379b0ef82c09) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0xa2ddb9ba…](https://sepolia.arbiscan.io/tx/0xa2ddb9bab553f09460540c5abc330736cdb17a8264f500144344dc1901fc8484) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x95176f03…](https://sepolia.basescan.org/tx/0x95176f03870dac6a1b04365a9395585c3a5dd1c551dce19e6ac4bed1369a9a81) | ScrubVaultV2 0x8f893349890e155BF06D18b9F3EC6F0f128e4E3B |
| vault credit position | PASS | [0x121333d2…](https://sepolia.basescan.org/tx/0x121333d223c67cc1804cff0ff1bb5a68782510eb7a9298d5cd08456a580e0177) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0xf3d91898…](https://sepolia.basescan.org/tx/0xf3d91898632c87dfdf4d7cd3e2f909f0ea5e87c0cae3ff26e83ff9a9ae4af2e2) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0x4786d278…](https://sepolia.basescan.org/tx/0x4786d2784628225127121ec6acf8c46c279c4f1bd82d186a18cb2d7b54540d6a) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0xa660f1a5…](https://sepolia.basescan.org/tx/0xa660f1a5232f479feba15b3294d23527d6fb7175a25871e991dd18e5210e2ee9) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940001 -> 940001 blocks 76212592->76212695 2026-12-25T02:06:26.510Z -> 2026-12-25T02:06:47.157Z, supplyRateRay 12476304662785964564870920 |
| recovery propose (timelocked) | PASS | [6df6682cee…](https://stellar.expert/explorer/testnet/tx/6df6682ceed39d8deb6cd3514f409c2b276892232aed95217e3d887220fcc65a) | proposal 2, 0.1 USDC to deployer, execute_after 1798337294 (48h delay), nothing moved |
| recovery execute before delay | BLOCKED | [9c1fd73487…](https://stellar.expert/explorer/testnet/tx/9c1fd734870d0770896de1c729f8d3127a0adb4708c2a5e8b10a5a38b073b739) | RecoveryTooEarly #27 even with valid treasurer signature |
| recovery cancel | PASS | [440f4434b2…](https://stellar.expert/explorer/testnet/tx/440f4434b2fe69471e9cdaf8166e1567d219ae1160fa5599b83c95a711e28ffb) | proposal 2 cancelled before execution |
| attest valid 2-of-3 | PASS | [00376548c6…](https://stellar.expert/explorer/testnet/tx/00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 38.4M |
| valuation quorum + peg gate pass | PASS | [e4b939fd34…](https://stellar.expert/explorer/testnet/tx/e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [e4b939fd34…](https://stellar.expert/explorer/testnet/tx/e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 82887420… |
| CCTP mint into vault | PASS | [0x1221a444…](https://sepolia.basescan.org/tx/0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0x39396b24dc4B170E7A179D28A3c9638A3935fEEc |
| vault credit headline route | PASS | [0x393fc405…](https://sepolia.basescan.org/tx/0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0x16677c92…](https://sepolia.basescan.org/tx/0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [ecca993f89…](https://stellar.expert/explorer/testnet/tx/ecca993f89b3444c3a3fe60585495ac4a104527a47b17231d7b04bae6cb91724) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0xaf79db63…](https://sepolia.basescan.org/tx/0xaf79db637d3644f3201be99e1cd8689c8ac21371a9ff93c3027c4bdec893e36c) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0x5735e30b…](https://sepolia.basescan.org/tx/0x5735e30b89786c497edf7a7b99eb3f574d2a6b4599b2d5b8c46f504c943fdc63) | executed on receiver, executedCount=1, lastRouteId=0x82887420… |
| layerzero send | PASS | [3ef81b1eb4…](https://stellar.expert/explorer/testnet/tx/3ef81b1eb481d9cf47121abd67704cf673668169a86e14f3c7607d138e5e005c) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0x824ced23…](https://sepolia.arbiscan.io/tx/0x824ced234e087fee7205918b52c1d83a3abf1e426fbcacf2986d0bee7532a9f4) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
