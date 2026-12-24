# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 21 Dec 2026, on a fresh redeployment after the Phase B contract fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.3M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99979, RedStone 0.99980) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 45583.83, RedStone 45533.87, Chainlink 45643.16) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x3b5f394f…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2472% APR; accrual read back 2026-12-21 09:04 UTC, block 74610071 | [supply tx](https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3) |
| Attack lab | 15 bad routes blocked, each by a named gate (14 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 125 passing: 25 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 21 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 08:53:26Z, ledger 6363910 | 08:53:31Z, ledger 6363911 | 5 seconds |
| Burn to mint | 08:53:31Z | 08:53:38Z, Base Sepolia block 74606749 | 7 seconds |
| Mint to credit | 08:53:38Z | 08:53:50Z, block 74606809 | 12 seconds |
| Credit to supply | 08:53:50Z | 08:53:55Z, block 74606835 | 5 seconds |
| Attest to supply, end to end | 08:53:26Z | 08:53:55Z | 29 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CAIWA2IYY2AWTIOMT4Y54HU7P2LFLXCSG36T477J2FLXFYNTF445SXI5),
[quorum](https://stellar.expert/explorer/testnet/contract/CAPFFNYHAYEOA5IEVXD5UKU3XUXC4OCL33SAN6BVDA5PXEQ5KKC5XBS3),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CCUE2D5NXPIZRNYFPFKTO37JMPBSKPY3ULJ5XBA3USY7XFK2XVZELWNX),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CCH224CODUEJ5R7JYJ4HFT3TFIMRTPX272QQSL2QNKX5PA4JKZWP5EP4),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CDXW3QVNIT6JD254NUXDC33F62CBFYCZEPLUYXVIQLV5CNIAGG6V74KL).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0xb05e1ea9C1a92bfB4CB1b5255A09A16036A8043A),
[position verifier](https://sepolia.basescan.org/address/0xe7ff8DE1F74c31bbAcAc6ff5C8A5638e72F6E827).
Every ID and hash is in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Attack lab

Fifteen bad routes are documented below: `make attack` runs fourteen of them against the live testnet contracts, and the duplicate attestor signer row is proven by its submitted failed transaction in the evidence matrix. The production peg gate passing on live Reflector and RedStone readings is proven inside the production route transaction above; the depeg row below uses a clearly labeled test reader, because live USDC did not depeg. The USDC/USD peg gate is the primary price check on the asset moving; the BTC/USD quorum checks the NAV valuation of non-stablecoin reserves, and disagreement blocks the route by design.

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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/33b7ec4cf687096609c42ccfe1857d219c5f2c3f7b1030eac4a00e5f325bf3dd) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/69fa76ed2be47126410d43edf79230aa56f5c2564e2eb01376ca391e7ab05f16) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |

## Evidence matrix

39 rows: 17 PASS, 22 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, and the depeg row with `node scripts/depeg-test-reader.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [49a48bb200…](https://stellar.expert/explorer/testnet/tx/49a48bb200696b0d3da1db8eeb20806d12108d32e42bdbeb5550f510c7f05fca) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [8fba25a474…](https://stellar.expert/explorer/testnet/tx/8fba25a4747889499b78bb7ce843c188efcb0ec532a6f323602cb7acefe64704) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [fc2c29d64b…](https://stellar.expert/explorer/testnet/tx/fc2c29d64bf259443f363454ac7be2310137b7f46953ec229d9996008cec88e7) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [b64b2d862f…](https://stellar.expert/explorer/testnet/tx/b64b2d862f82957c1f3aeb9906ece5d1509447b7dc73d38fdd0f5706162a15a1) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [791ea853ae…](https://stellar.expert/explorer/testnet/tx/791ea853aed81cc03247edc72b2968abe9d6ca7536bf66e83d81d59ebf4f5171) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [f73f0419ef…](https://stellar.expert/explorer/testnet/tx/f73f0419ef1fd21de5e5deebe162d29870e77e988748ab220959b711a7c05f88) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [ea8f665451…](https://stellar.expert/explorer/testnet/tx/ea8f665451bdf03d4722da47edbf0fce81bfb04a7b9af1a48c97f22f1ff4151b) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [be76478efd…](https://stellar.expert/explorer/testnet/tx/be76478efd38942cc16718a74f4577e3103cec153a53973a5037999dbe11c0f4) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [a97efd7922…](https://stellar.expert/explorer/testnet/tx/a97efd7922b801b9cad4edf8b8ef5b7656ec1f79f777d04a6f3dfeb01b273980) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [33d90f06b0…](https://stellar.expert/explorer/testnet/tx/33d90f06b0a847ae12a5c7690fe28d7a45b7060c7b9f395c886e7eae56c3431e) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [709429e7f6…](https://stellar.expert/explorer/testnet/tx/709429e7f62401b2e6a6f0fde9ee2f9b6a09804c2d488b859f17c2322d1574d5) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [89bb852871…](https://stellar.expert/explorer/testnet/tx/89bb852871825fbe6ee7146f1986480ef79a6e049d2f1327769d6950466f3e71) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [2f96f304a8…](https://stellar.expert/explorer/testnet/tx/2f96f304a8546c9e5c6edb321ba15be4bb51e1d615209265724c5d3f88da61fd) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [a2d3e03970…](https://stellar.expert/explorer/testnet/tx/a2d3e039705804915311d11ff245dc56ea616dc871df0659ecf4a429757d9ef0) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| non-production rail | BLOCKED | [35dbd33130…](https://stellar.expert/explorer/testnet/tx/35dbd331305ac49362fdc74132f841bfffe598c69050933813429e35b740fd4c) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [f4d4a18c01…](https://stellar.expert/explorer/testnet/tx/f4d4a18c01bec289f8d05cd6c8efa9acb19fdccda0fb22cd159e41ac7ed223ee) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [69fa76ed2b…](https://stellar.expert/explorer/testnet/tx/69fa76ed2be47126410d43edf79230aa56f5c2564e2eb01376ca391e7ab05f16) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [809ea77712…](https://stellar.expert/explorer/testnet/tx/809ea77712895c5fa74a2c550e6eb73594febc4ff5151634bae459c367ab51e8) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| USDC depeg 0.95 (test reader) | BLOCKED | [33b7ec4cf6…](https://stellar.expert/explorer/testnet/tx/33b7ec4cf687096609c42ccfe1857d219c5f2c3f7b1030eac4a00e5f325bf3dd) | PegBroken #19 via labeled test peg reader CC4SSMGMLELI2INWAEIXSFQJZS35LT4Y334WMDHTNCLWXLCEDY7MXA3P returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| axelar unapproved execution | BLOCKED | [0xed4b19c9…](https://sepolia.basescan.org/tx/0xed4b19c9ab4d8a058aed1d12a40310cf4085c97ffc25f4d03e38825a95efafae) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0x56b86666…](https://sepolia.arbiscan.io/tx/0x56b86666436eebf6e9e1315b8badec22515b980383bb7f7685b57e340357b1bf) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x3675dcbe…](https://sepolia.basescan.org/tx/0x3675dcbed7022a5b61bc4852c87a55f609acd4d7645436c154d32e5054a03ea9) | ScrubVaultV2 0x0847f4f17286EDE10D3657b8Dc4C4ACef71FBD6B |
| vault credit position | PASS | [0x1b24c33a…](https://sepolia.basescan.org/tx/0x1b24c33a550074de056ef3b1462129714d87e7e7fdcef4dd920d0d033e4dcc56) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0xf03b09c0…](https://sepolia.basescan.org/tx/0xf03b09c088ed33ccdf8242a30b4f59c76088242953b27f2319de34f7020cc835) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0x89a31107…](https://sepolia.basescan.org/tx/0x89a3110772def79a23afb8f373ee836daca03e94f1375d1780054c5a5bc683aa) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0x00a41a0c…](https://sepolia.basescan.org/tx/0x00a41a0c96e4fbfefc0153fb678d2ab396f0ef8c68b214bab60ee1106c594061) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940001 -> 940001 blocks 74609967->74610071 2026-12-21T09:04:21.394Z -> 2026-12-21T09:04:42.306Z, supplyRateRay 12472139232581843849696229 |
| attest valid 2-of-3 | PASS | [958abf95f1…](https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 8, CPU 38.3M |
| valuation quorum + peg gate pass | PASS | [f5dae744ff…](https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [f5dae744ff…](https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 3b5f394f… |
| CCTP mint into vault | PASS | [0x4a8421da…](https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0xeA144655E1bA19c4d428569266E21a25BFad7835 |
| vault credit headline route | PASS | [0x2847fc3b…](https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0xd4984e08…](https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [c3efcef126…](https://stellar.expert/explorer/testnet/tx/c3efcef12624ae4db1f3722b906eb1249a56075af79e3ae4201b5c5bfdb00f06) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0x420d7912…](https://sepolia.basescan.org/tx/0x420d7912103413ee776d4a4d811bb7ae78286362c6e681495612fa636eee7b8f) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0xa4ebc605…](https://sepolia.basescan.org/tx/0xa4ebc6052b05ae0446a5bb371868c2ba80d76629041e190fe3cf0cdc5575dc7f) | executed on receiver, executedCount=1, lastRouteId=0x3b5f394f… |
| layerzero send | PASS | [ec07bcc959…](https://stellar.expert/explorer/testnet/tx/ec07bcc959fcab80fbbe45bc721f3499ff23051ff84efb08a70c9b1d63c4cd3c) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0xae11556a…](https://sepolia.arbiscan.io/tx/0xae11556a1360598e0ac82a52d038df827941ea11a2e524d7d41ec6655bef5e0d) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
