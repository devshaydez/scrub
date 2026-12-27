# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 27 Dec 2026, on a fresh redeployment closing the attestation holes (proved total cap `AttestationCapExceeded` #32, new epoch revokes old `AttestationRevoked` #33, network/router-bound V2 signatures, burn return checked against routeId before credit) on top of the contract hygiene round (allowlist TTL extension on route read, attestor overwrite rejected `AttestorExists` #31, treasurer rotation proof-of-possession, two-step `accept_admin`, constructor and cap/fee bounds) on top of admin hardening (timelocked loosening changes with guardian veto, 2-of-2 multisig admin), timelocked recovery (`RecoveryTooEarly` #27), epoch monotonicity and reserve-ratio floor fixes, on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 40.5M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/3fe1c788b364e3feda8d4c2102a189bd3f36104ab7eaa5d53b3d0fd61214d7fe) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99972, RedStone 0.99986) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 49296.87, RedStone 49129.10, Chainlink 49209.28) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/be2da4c4d87241b511241e7527078a4c4ee9234959bf8b0aa458ea2451bc9a93) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0x70ca1926c8fbbb7eeab285c1ec3952a0bbe36341657c9ef3759d5d77668dd509) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0xdd782c36…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0xf46fbfe16eb123be74758d1e1a4463ddda86338acbd75331eec4fc5ffb9492da) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2477% APR; accrual read back in the yield row below, totalAssets 940001 | [supply tx](https://sepolia.basescan.org/tx/0x052804ecf9dc4dcb4dcede8b183dcda8bcc08b440cb8be51c7bbe5afb2782cb8) |
| Attack lab | 20 bad routes blocked, each by a named gate (19 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 180 passing: 73 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops; property sweeps counted separately, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 27 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 00:10:05Z, ledger 6461309 | 00:10:10Z, ledger 6461310 | 5 seconds |
| Burn to mint | 00:10:10Z | 00:10:16Z, Base Sepolia block 77041740 | 6 seconds |
| Mint to credit | 00:10:16Z | 00:10:30Z, block 77041808 | 14 seconds |
| Credit to supply | 00:10:30Z | 00:10:35Z, block 77041835 | 5 seconds |
| Attest to supply, end to end | 00:10:05Z | 00:10:35Z | 30 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CBX6MLM5UM2TBMU4IOYLPVJJ5JIESPT32MCHB535VAZQZT7YSH6AWLCM),
[quorum](https://stellar.expert/explorer/testnet/contract/CBUFLZJT5WOFXFVMEDN4WQVVNXIGNM224BJR6IBN7JYBTUSEGROAWBP3),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CCMQGF42KLWQ2LD6VM25YZUYXO2JZAIUMYPC2PW7PBGIPUJ4NZWVXQS4),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CAXOZWVIGWZZ4VDBH62O2RXNY5EILAMCI5G5JVBE7HGVMPYDMKWDUJXL),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CBABEBE2VGQB67DIJKQPHEEEM72SA6BP5L3RPVOH7MVRM54DZS24LL6S).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x6B39C858962D25B2F5d0310B8E17eE23855d9414),
[position verifier](https://sepolia.basescan.org/address/0xCfB0d12291Fe348932357935c26308b7CE2abC87).
Every ID and hash is in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Attack lab

Twenty bad routes are documented below: `make attack` runs nineteen of them against the live testnet contracts, and the duplicate attestor signer row is proven by its submitted failed transaction in the evidence matrix. The production peg gate passing on live Reflector and RedStone readings is proven inside the production route transaction above; the depeg row below uses a clearly labeled test reader, because live USDC did not depeg. The USDC/USD peg gate is the primary price check on the asset moving; the BTC/USD quorum checks the NAV valuation of non-stablecoin reserves, and disagreement blocks the route by design. Three of these attacks also run live from the evidence site's Developers screen **Break it** button (replayed epoch, forced 0.95 depeg via the labeled test reader, 99.99% reserve ratio), each submitting a failing testnet transaction against the demo sandbox and linking the blocked result; the same screen shows a mainnet panel with a recorded 2026-12-26 Reflector mainnet simulation read (labeled recorded) and a live mainnet ledger health check, no signing or spend.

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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/29831a5aef43f3d8269340cd1966c16e4583b0ba71d29a03652d22301da4c2ca) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/ece4bbca95d7df33d6235c10b97a41d0d7abdbcc9383bdf392d9f4331876bf42) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/5bd4887ab1d6078a8df70a9ac2403ab17a64c2cca1e238c970cecaca3cce6ef3) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/e2c1de570c799c716d2ba662359b6a4cea8e0f6cd6d11305e45466eb3702e483) |
| Split routes over the proved total cap | Attestation total cap | `AttestationCapExceeded` #32: the circuit proves `max_total_amount` <= liabilities, the router tracks `routed_total`, and a route past the proved 10 USDC cap failed on a submitted tx: [tx](https://stellar.expert/explorer/testnet/tx/40355820b4c2cf3f1fd91562c6145c89d8480d1b31a4b09cccce0807b71a970d) |
| Route on a revoked old epoch | Epoch revocation | `AttestationRevoked` #33: after a newer epoch attested, routing on the old attestation failed on a submitted tx: [tx](https://stellar.expert/explorer/testnet/tx/aa7bbec51751a72f8c48a2869b21bd2dd863ac95b050e66e7d93d2196c549819) |
| Report signature for another router | Network/router-bound signatures | ML-DSA-65 host trap (CAP-87) on a submitted tx: signatures bind the Stellar network ID and router address, so a signature made for a different router does not verify here: [tx](https://stellar.expert/explorer/testnet/tx/015415f2ada9779c17d1db8fb4ca8b48bf788367035d91c75c6a0bb34916d43c) |

## Evidence matrix

51 rows: 21 PASS, 30 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, the depeg row with `node scripts/depeg-test-reader.mjs`, and recovery rows with `node scripts/recovery-evidence.mjs`, and admin-hardening rows with `node scripts/admin-evidence.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [fffeeef9ac7a…](https://stellar.expert/explorer/testnet/tx/fffeeef9ac7aa281673e2676c724dd8d2a2bb0b4a14f7bfc9f142a7cde9a53c3) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [d03839509205…](https://stellar.expert/explorer/testnet/tx/d0383950920536c8958cfe342b587287b079ccf891e45006883e2f2a27340e72) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [359488827eb6…](https://stellar.expert/explorer/testnet/tx/359488827eb6fd346e708d853bcc10bae7662fb3ad06dbe132b202fe84eefd94) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [c330efb88eb1…](https://stellar.expert/explorer/testnet/tx/c330efb88eb12433bacc529ff52890f6352944350b33918e508cb3f2bff276e9) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [cb444654f0e1…](https://stellar.expert/explorer/testnet/tx/cb444654f0e15c0fda7410a6f24c8eb1821d511baa9165ef76deeb9c7bce648a) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [d7fe723daf24…](https://stellar.expert/explorer/testnet/tx/d7fe723daf242b17b7f50fbed4e8fd8808d5cd06e62ad94150202dd14932ff2e) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [0e4d3240b5ba…](https://stellar.expert/explorer/testnet/tx/0e4d3240b5baa2878822d78d668a2c262a021c8e202c78b95dc630d429a8e73b) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [79f5a5037c4d…](https://stellar.expert/explorer/testnet/tx/79f5a5037c4da4f9c559d171bb498e40ffe24d379178327565a1767e0c866f80) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [f2687990c12c…](https://stellar.expert/explorer/testnet/tx/f2687990c12cce7e6f20458a75f3aa887aad7f7cd88094c4785714a8caff8a40) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [a1b3761666e2…](https://stellar.expert/explorer/testnet/tx/a1b3761666e28f1703e4ab3d02cfe4205e0dbfcef71d7c254e112728838853e9) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [e81ea07c6ffd…](https://stellar.expert/explorer/testnet/tx/e81ea07c6ffd72f9dcedc603ada9df20851d9651aba1ac73e74bf771cff86d07) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [c61841c2b768…](https://stellar.expert/explorer/testnet/tx/c61841c2b768a8835659dc23bd27263a15d900c5e6c725a290adb81147afdb2b) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [414b71303b84…](https://stellar.expert/explorer/testnet/tx/414b71303b840935bec4c4c0a8dc35bfa76215deb9c3828151038537c1fee5e4) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [d0129405746a…](https://stellar.expert/explorer/testnet/tx/d0129405746ab08abeaa402a8e1ccd52e2d7f7d4f2f1c8e94b53a20d5e6b0c9c) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| route on revoked old epoch | BLOCKED | [aa7bbec51751…](https://stellar.expert/explorer/testnet/tx/aa7bbec51751a72f8c48a2869b21bd2dd863ac95b050e66e7d93d2196c549819) | AttestationRevoked #33 (new epoch revokes old); status=FAILED; HostError: Error(Contract, #33) |
| non-production rail | BLOCKED | [dab56cd8bb7d…](https://stellar.expert/explorer/testnet/tx/dab56cd8bb7df967c31fc785faf076f88e796c5650b876c519a3676972adbd67) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [04ff6c64fc2b…](https://stellar.expert/explorer/testnet/tx/04ff6c64fc2b4f4d860a2a343c6aff7f27190d4972d733607378a0d7d261d7d2) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [ece4bbca95d7…](https://stellar.expert/explorer/testnet/tx/ece4bbca95d7df33d6235c10b97a41d0d7abdbcc9383bdf392d9f4331876bf42) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [610b4b17816d…](https://stellar.expert/explorer/testnet/tx/610b4b17816d56f49a78a2b04f0adfbf3a7dadbaf313ae27f98f0239da205663) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [5bd4887ab1d6…](https://stellar.expert/explorer/testnet/tx/5bd4887ab1d6078a8df70a9ac2403ab17a64c2cca1e238c970cecaca3cce6ef3) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [e2c1de570c79…](https://stellar.expert/explorer/testnet/tx/e2c1de570c799c716d2ba662359b6a4cea8e0f6cd6d11305e45466eb3702e483) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| amount over attestation total cap | BLOCKED | [40355820b4c2…](https://stellar.expert/explorer/testnet/tx/40355820b4c2cf3f1fd91562c6145c89d8480d1b31a4b09cccce0807b71a970d) | AttestationCapExceeded #32 (proved 10 USDC total cap); status=FAILED; HostError: Error(Contract, #32) |
| report signature for other router | BLOCKED | [015415f2ada9…](https://stellar.expert/explorer/testnet/tx/015415f2ada9779c17d1db8fb4ca8b48bf788367035d91c75c6a0bb34916d43c) | ML-DSA-65 host trap CAP-87 (network/router-bound); status=FAILED; HostError: Error(Crypto, InvalidInput) |
| axelar unapproved execution | BLOCKED | [0x4b682e3ab2…](https://sepolia.basescan.org/tx/0x4b682e3ab2b276348fce5da5b5ce0d9a36c04a92cd7eee821433975937f40982) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0x8637cd482b…](https://sepolia.arbiscan.io/tx/0x8637cd482b8d07295e8c566150c81d72becbecaf9fe60f9b374819da63ef8057) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0x491dc540cd…](https://sepolia.basescan.org/tx/0x491dc540cd4b061520103eb0fe584eef8d07ebcdf5d198b851e6d19cd3f3eddf) | ScrubVaultV2 0xaEAB61E092850cB8A3F0A01266e1B9a7C1684Def |
| vault credit position | PASS | [0x5b4c44494d…](https://sepolia.basescan.org/tx/0x5b4c44494d9c326ff48e20430d30cf69ec846281816c32a7e8c98f9c3f29270f) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0xfe8e97c32d…](https://sepolia.basescan.org/tx/0xfe8e97c32db0ee4aae43caadc45527721749db999e94133d3784de7a37e0deda) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0xc15e011f1c…](https://sepolia.basescan.org/tx/0xc15e011f1ceba4126eab0eadc9cd70e7e4e63b46e4218e1359aa918305fa8fda) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0xd883196c9c…](https://sepolia.basescan.org/tx/0xd883196c9cd41876b36d2dfbf879c8faa1b73f1bfa7f8f2795f2b37ea344de67) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940001 -> 940001 blocks 77045896->77046001 2026-12-27T00:24:07.190Z -> 2026-12-27T00:24:28.173Z, supplyRateRay 12478408809650168759132984 |
| USDC depeg 0.95 (test reader) | BLOCKED | [29831a5aef43…](https://stellar.expert/explorer/testnet/tx/29831a5aef43f3d8269340cd1966c16e4583b0ba71d29a03652d22301da4c2ca) | PegBroken #19 via labeled test peg reader CDUISYNHVIL4XO7ZXWPLVX6R32RDSP3P4B73RUQFIS5CZFW4CAXQGFAD returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| recovery propose (timelocked) | PASS | [b112ea64a6fe…](https://stellar.expert/explorer/testnet/tx/b112ea64a6fe0ecc48d9a6fbbd8cb7486d16229420178b7f64a2b60a55e9f5cf) | proposal 1, 0.1 USDC to deployer, execute_after 1798504000 (48h delay), nothing moved |
| recovery execute before delay | BLOCKED | [9bb6e25a788b…](https://stellar.expert/explorer/testnet/tx/9bb6e25a788bb879427dcb2d0c2db5c8a857bb50e3e8e1055773b04b28ec4bf7) | RecoveryTooEarly #27 even with valid treasurer signature |
| recovery cancel | PASS | [ec32e74a9b57…](https://stellar.expert/explorer/testnet/tx/ec32e74a9b574f393bb50141aa9dd9d754d96397ed3616191058701f99c5da78) | proposal 1 cancelled before execution |
| admin propose treasurer rotation | PASS | [b23c393bd0a0…](https://stellar.expert/explorer/testnet/tx/b23c393bd0a05beb607213dd539e3ae805c40b27ca9466409c54fab6ab446590) | proposal 1 by 2-of-2 multisig admin, 48h timelock, nothing changed yet |
| admin execute rotation before delay | BLOCKED | [a6f208dde733…](https://stellar.expert/explorer/testnet/tx/a6f208dde7334cc9cab27fc318a522dd7ee202491f12bb3d04a481549b2f4495) | AdminChangeTooEarly #29 |
| guardian veto rotation | PASS | [4043e5d67110…](https://stellar.expert/explorer/testnet/tx/4043e5d671105daef7011cb7c254e2a01e69f786b79c09d45e367749df763695) | separate guardian key vetoed the pending rotation |
| admin execute vetoed rotation | BLOCKED | [c519d64933c0…](https://stellar.expert/explorer/testnet/tx/c519d64933c09739ea23f28b4caf0ed5662bfeed5bc9872bb35a226d905b6ae8) | AdminChangeNotFound #28, veto cannot be overridden by admin |
| attest valid 2-of-3 | PASS | [3fe1c788b364…](https://stellar.expert/explorer/testnet/tx/3fe1c788b364e3feda8d4c2102a189bd3f36104ab7eaa5d53b3d0fd61214d7fe) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 40.5M |
| valuation quorum + peg gate pass | PASS | [be2da4c4d872…](https://stellar.expert/explorer/testnet/tx/be2da4c4d87241b511241e7527078a4c4ee9234959bf8b0aa458ea2451bc9a93) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [be2da4c4d872…](https://stellar.expert/explorer/testnet/tx/be2da4c4d87241b511241e7527078a4c4ee9234959bf8b0aa458ea2451bc9a93) | 1 USDC burned on Stellar after all gates, nonce 1, route ID dd782c36… |
| CCTP mint into vault | PASS | [0x70ca1926c8…](https://sepolia.basescan.org/tx/0x70ca1926c8fbbb7eeab285c1ec3952a0bbe36341657c9ef3759d5d77668dd509) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0xdE49f728EbDA1D9ED3cb3720526ad726833e8CaF |
| vault credit headline route | PASS | [0xf46fbfe16e…](https://sepolia.basescan.org/tx/0xf46fbfe16eb123be74758d1e1a4463ddda86338acbd75331eec4fc5ffb9492da) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0x052804ecf9…](https://sepolia.basescan.org/tx/0x052804ecf9dc4dcb4dcede8b183dcda8bcc08b440cb8be51c7bbe5afb2782cb8) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [cd85b67d9059…](https://stellar.expert/explorer/testnet/tx/cd85b67d9059cbff90142636eef8a1c30afe7205e9c74452fa2810d88b5d5524) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0x304cb29b60…](https://sepolia.basescan.org/tx/0x304cb29b60c9665bbc2bd6b006d20c93bfdf0deb644339fb17e568fd2f52ebb6) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0x80484036b6…](https://sepolia.basescan.org/tx/0x80484036b6bce782ac5e921a0e2b071c3cdec081c8979080302f0288dc9172dc) | executed on receiver, executedCount=1, lastRouteId=0xdd782c36… |
| layerzero send | PASS | [baf6c350eb4a…](https://stellar.expert/explorer/testnet/tx/baf6c350eb4ab32b12c08124bf91bd8db894367c5959c19fd98ff25f2ca0707d) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0xfac5ea6f8a…](https://sepolia.arbiscan.io/tx/0xfac5ea6f8a36c3ff8514dc0e24fc9935f94c67297f308b798bb4f5643835c8d0) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
