# Scrub evidence

Demo video (95 seconds): https://youtu.be/u8QGO_MHkTo

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 28 Dec 2026, on a fresh redeployment with an on-chain reserve check (`ReserveShortfall` #34: reserve account balance of the labeled SCRUBRES test token, priced by the oracle quorum, must cover `max_total_amount` x `min_ratio` at route time) on top of closing the attestation holes (proved total cap `AttestationCapExceeded` #32, new epoch revokes old `AttestationRevoked` #33, network/router-bound V2 signatures, burn return checked against routeId before credit) on top of the contract hygiene round (allowlist TTL extension on route read, attestor overwrite rejected `AttestorExists` #31, treasurer rotation proof-of-possession, two-step `accept_admin`, constructor and cap/fee bounds) on top of admin hardening (timelocked loosening changes with guardian veto, 2-of-2 multisig admin), timelocked recovery (`RecoveryTooEarly` #27), epoch monotonicity and reserve-ratio floor fixes, on top of the Phase B fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](../ARCHITECTURE.md).

## Headline route

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 40.5M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/8ff1301cba3b52461bc7bb9624ddac349959d7d584e39efa4ad4825d77262ae4) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99971, RedStone 0.99977) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 49124.74, Redstone 49182.52, Chainlink 49158.18) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/296336299da1f987cf54becb918327722d2ded9b34fa25862b8f7e07c60e8f30) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0xaca112f8c2ea76876e1946d8be72cd54366cabbdf8baf0208ce6054324f4bb7b) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x32d366b6…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0x5bea32fd22968abe24f223854a974bf79190693e0c5cc172112bd9ee4ff4b65d) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2477% APR; accrual read back in the yield row below, totalAssets 940001 | [supply tx](https://sepolia.basescan.org/tx/0x84fb2663c74e1d147f3b67ab4e1ca24167addcdf7836bba49adcf40495771f03) |
| Attack lab | 21 bad routes blocked, each by a named gate (19 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 181 passing: 74 contract, 22 CLI, 48 circuit, 29 EVM, 8 ops; property sweeps counted separately, run locally by `make test`; CI runs the same suites on every push, and CI fails if the committed `dashboard/` differs from the `frontend/` source | `make test` |

### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 28 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 00:40:10Z, ledger 6478950 | 00:40:15Z, ledger 6478951 | 5 seconds |
| Burn to mint | 00:40:15Z | 00:40:23Z, Base Sepolia block 77482771 | 8 seconds |
| Mint to credit | 00:40:23Z | 00:40:37Z, block 77482844 | 14 seconds |
| Credit to supply | 00:40:37Z | 00:40:43Z, block 77482874 | 6 seconds |
| Attest to supply, end to end | 00:40:10Z | 00:40:43Z | 33 seconds |

Fee breakdown, withdrawal and route-lifecycle detail: [DETAILS.md](DETAILS.md).

## Contracts and explorer links

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CD5Y75MPYTMQJL6ADSZWFX5AZ5OPXKSPYSHGYGHVEO7ZWLXI32LRTSXG),
[quorum](https://stellar.expert/explorer/testnet/contract/CCUO57V6UPFAKWT6MPDLWU57PJ7V2O3ZSHEIHMA7NOPUK4LJ5JLDCXWC),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CB3YYJV22ARHU5L7PUWFFFONTMROBAVCGLQRJ7X42MBMHELXVBCYUJKR),
[Axelar adapter](https://stellar.expert/explorer/testnet/contract/CB6CWCIMTLJBDOETHICQUNHPFHIUPGMDSWSQSUY2QSYWMTJW7O2IAQZQ),
[LayerZero adapter](https://stellar.expert/explorer/testnet/contract/CBT5TPEMKRJ5HMGKURZY3ZO5TPYOOO4IGWXPKHX53YHF5637PVPEHEPQ).
Base Sepolia:
[ScrubVaultV2](https://sepolia.basescan.org/address/0x42eFd1806ABE35f369D32F08faeD16ebE87b4766),
[position verifier](https://sepolia.basescan.org/address/0xecE9cbb2Da1084Fb296eF2ba0Ab0fb0Ff75F24A3).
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
| USDC depeg (0.95 test reader) | Peg gate | `PegBroken` #19 on a submitted failed route tx against a test quorum/router wired to a clearly labeled test peg reader (not a live oracle): [tx](https://stellar.expert/explorer/testnet/tx/0c96ef23ab1855bf022a2efca4f115fcc243d4eb5426dcc963169b569df18302) |
| Only one attestor signature | Attestor threshold | `ThresholdNotMet` #20 |
| Duplicate attestor signer | Attestor threshold | `DuplicateSigner` #21 on a submitted failed tx in the evidence matrix: [tx](https://stellar.expert/explorer/testnet/tx/40ab25b3f99e51b40f460e65466f3b1b5fc6cd1bcdb14ccae70af7b24a197b1b) |
| Destination not allowlisted | Policy | `DestinationNotAllowed` #13 |
| Vault not allowlisted | Policy | `VaultNotAllowed` #14 |
| Non-production rail (rail 1) | Rail allowlist | `RailNotAllowed` #22; only rail 0 (CCTP) settles, signed rail cannot be swapped |
| Replayed attestation epoch | Epoch monotonicity | `EpochReplay` #24 on a submitted failed tx resubmitting the exact attestation that had just succeeded: [tx](https://stellar.expert/explorer/testnet/tx/d73445775468a5efb197ca4ff89642bf62f65c09e965a3070a6f2cdca6d42a3d) |
| Reserve ratio below floor | Reserve ratio floor | `ReserveRatioTooLow` #25 on a submitted failed tx with valid signatures and a valid proof for a 9999 bps floor: [tx](https://stellar.expert/explorer/testnet/tx/afe24b54261c44cf7456e891c239f2d65c130d2482be3b30ee1e583643e4c6ae) |
| Split routes over the proved total cap | Attestation total cap | `AttestationCapExceeded` #32: the circuit proves `max_total_amount` <= liabilities, the router tracks `routed_total`, and a route past the proved 10 USDC cap failed on a submitted tx: [tx](https://stellar.expert/explorer/testnet/tx/d2ee1a35bd780f9b1e53d6bccdd6c70ddd639c9713fdc196be72f7e3dc15b845) |
| Route on a revoked old epoch | Epoch revocation | `AttestationRevoked` #33: after a newer epoch attested, routing on the old attestation failed on a submitted tx: [tx](https://stellar.expert/explorer/testnet/tx/73de9671b33abfeaa55db16d44835fe5069007dcd7e5fccbeee149293f27f07b) |
| Reserves moved after attestation | On-chain reserve check | `ReserveShortfall` #34: reserve account drained below cap x ratio after attestation, route failed on a submitted tx, then refilled: [tx](https://stellar.expert/explorer/testnet/tx/0b636c999088095b1220a8cb2976c847545c73d727ae53e38a1632ecbacbb790) |
| Report signature for another router | Network/router-bound signatures | ML-DSA-65 host trap (CAP-87) on a submitted tx: signatures bind the Stellar network ID and router address, so a signature made for a different router does not verify here: [tx](https://stellar.expert/explorer/testnet/tx/a60cb5450fec2b4467dbfad9737477d4bf9dc52bcd2bb9ed6401f08f4d64d9f6) |

## Evidence matrix

52 rows: 21 PASS, 31 BLOCKED.

Every pass and blocked scenario below was executed on testnet and recorded with its transaction hash in `deployments.json`. Blocked rows are submitted transactions that failed on-chain, except reserves-below-liabilities, where no valid proof and therefore no transaction can exist. Rerun the Stellar rows with `node scripts/evidence-matrix.mjs`, the EVM rows with `node evm/scripts/evidence-matrix-evm.mjs`, the depeg row with `node scripts/depeg-test-reader.mjs`, recovery rows with `node scripts/recovery-evidence.mjs`, admin-hardening rows with `node scripts/admin-evidence.mjs`, and the reserve-shortfall row with `node scripts/reserve-evidence.mjs`.

Withdraw and nullifier rows run on the matrix vault, a test deployment of the same ScrubVaultV2 contract, so destructive nullifier and wrong-proof cases do not disturb the headline vault, where the headline mint, credit, Aave supply and yield accrual are proven under one route ID.

| Scenario | Result | Tx | Detail |
|---|---|---|---|
| reserve shortfall | BLOCKED | [0b636c999088…](https://stellar.expert/explorer/testnet/tx/0b636c999088095b1220a8cb2976c847545c73d727ae53e38a1632ecbacbb790) | reserve account drained below cap x ratio after attestation; route refused ReserveShortfall #34, refill recorded |
| reserves below liabilities | BLOCKED | no tx exists (see detail) | ZK circuit assertion at proving time, no tx can exist: Error: Assert Failed. Error in template Num2Bits_5 line: 38 |
| proof bound to a different report | BLOCKED | [d4ba39a48f0d…](https://stellar.expert/explorer/testnet/tx/d4ba39a48f0d6e797ea98cf954d6fec26ca6acd03b83165f90f49438b1d5f70e) | CommitmentMismatch #3; status=FAILED; HostError: Error(Contract, #3) |
| flipped attestor signature | BLOCKED | [963270de9eb7…](https://stellar.expert/explorer/testnet/tx/963270de9eb7a653493b3e6bf907133c897e1b9bca95b827b5f6779bddaefce4) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| stale oracle readings | BLOCKED | [d4076a63be56…](https://stellar.expert/explorer/testnet/tx/d4076a63be566381c12067452c20e7f3e1263aff96cfa17558c9578bc5df9d32) | StaleOracle #5; status=FAILED; HostError: Error(Contract, #5) |
| USDC peg broken | BLOCKED | [9760478a89e2…](https://stellar.expert/explorer/testnet/tx/9760478a89e2e300a9885d9b12fa929cec884d46decfe6d9d90256a15710c8af) | PegBroken #19; status=FAILED; HostError: Error(Contract, #19) |
| peg band restored | PASS | [086330386453…](https://stellar.expert/explorer/testnet/tx/086330386453b06d95dc47b60ef683dc92dc53a751d64f0959bad74c6f1fdd99) | peg_band_bps back to 100 |
| flipped treasurer signature | BLOCKED | [518dde0704a7…](https://stellar.expert/explorer/testnet/tx/518dde0704a7a61ea019ebbb3bff1a6ded1c8af75d83c358f3b88c876a61ae21) | ML-DSA-65 host trap CAP-87; status=FAILED; HostError: Error(Crypto, InvalidInput) |
| replayed route nonce | BLOCKED | [a5e16663becd…](https://stellar.expert/explorer/testnet/tx/a5e16663becd9495e339713c7d02d48fbb407c530325fc872c197051b4ee588e) | NonceUsed #6; status=FAILED; HostError: Error(Contract, #6) |
| expired route authorization | BLOCKED | [e5cf1c92e641…](https://stellar.expert/explorer/testnet/tx/e5cf1c92e6415724067808b6eb521e8f21fcb2b5c0d35e799c09404f351ccae8) | Expired #7; status=FAILED; HostError: Error(Contract, #7) |
| amount over policy cap | BLOCKED | [ddc0385fa52c…](https://stellar.expert/explorer/testnet/tx/ddc0385fa52c58f6521d51e3cef7c4e8226d5c46951641c36b61898758b163ff) | PolicyLimit #8; status=FAILED; HostError: Error(Contract, #8) |
| destination not allowlisted | BLOCKED | [f06d53edabfe…](https://stellar.expert/explorer/testnet/tx/f06d53edabfe3a2b721151f9e0920b052028400bcbf8516a2234c228ddbee6ec) | DestinationNotAllowed #13; status=FAILED; HostError: Error(Contract, #13) |
| vault not allowlisted | BLOCKED | [98726eec9adf…](https://stellar.expert/explorer/testnet/tx/98726eec9adf5b42d72d61f04377d0b8584f91612fa4a4d28b26f4b3bb9d51dd) | VaultNotAllowed #14; status=FAILED; HostError: Error(Contract, #14) |
| route while paused | BLOCKED | [d48d0b57f828…](https://stellar.expert/explorer/testnet/tx/d48d0b57f828315bb57d4f24631ba18dd4ace0804e2e5327244564c3c1e0c50e) | Paused #9; status=FAILED; HostError: Error(Contract, #9) |
| attest bad valuation (setup) | PASS | [23139e37a87b…](https://stellar.expert/explorer/testnet/tx/23139e37a87b00afb1500cee9e65d32d6cd5ed2bab8eb7db8848669d16176b97) | attestation stored; route must fail quorum |
| valuation no oracle agrees with | BLOCKED | [d3a137617b80…](https://stellar.expert/explorer/testnet/tx/d3a137617b8019666366844813fad35ad8535d4701d2ee235ab01c3ef01d5284) | QuorumFailed #4; status=FAILED; HostError: Error(Contract, #4) |
| route on revoked old epoch | BLOCKED | [73de9671b33a…](https://stellar.expert/explorer/testnet/tx/73de9671b33abfeaa55db16d44835fe5069007dcd7e5fccbeee149293f27f07b) | AttestationRevoked #33 (new epoch revokes old); status=FAILED; HostError: Error(Contract, #33) |
| non-production rail | BLOCKED | [04675ef10bbb…](https://stellar.expert/explorer/testnet/tx/04675ef10bbbbc6846c7f400fec683499dea73b2517a8a5a6a5fc77a8c474f2e) | RailNotAllowed #22; status=FAILED; HostError: Error(Contract, #22) |
| only one attestor signature | BLOCKED | [5a4dfac96b8d…](https://stellar.expert/explorer/testnet/tx/5a4dfac96b8dbaffe0db9c63033150df05e9f0e49fcc44d440950939964b5724) | ThresholdNotMet #20 (2-of-3); status=FAILED; HostError: Error(Contract, #20) |
| duplicate attestor signer | BLOCKED | [40ab25b3f99e…](https://stellar.expert/explorer/testnet/tx/40ab25b3f99e51b40f460e65466f3b1b5fc6cd1bcdb14ccae70af7b24a197b1b) | DuplicateSigner #21; status=FAILED; HostError: Error(Contract, #21) |
| unregistered attestor signer | BLOCKED | [0049dc59c374…](https://stellar.expert/explorer/testnet/tx/0049dc59c37442cfa60d5dd5f5a4ed8d9561dab9ac9f0ea5b0204e6dac29ea8d) | AttestorInactive #1; status=FAILED; HostError: Error(Contract, #1) |
| replayed attestation epoch | BLOCKED | [d73445775468…](https://stellar.expert/explorer/testnet/tx/d73445775468a5efb197ca4ff89642bf62f65c09e965a3070a6f2cdca6d42a3d) | EpochReplay #24; status=FAILED; HostError: Error(Contract, #24) |
| reserve ratio below floor | BLOCKED | [afe24b54261c…](https://stellar.expert/explorer/testnet/tx/afe24b54261c44cf7456e891c239f2d65c130d2482be3b30ee1e583643e4c6ae) | ReserveRatioTooLow #25; status=FAILED; HostError: Error(Contract, #25) |
| amount over attestation total cap | BLOCKED | [d2ee1a35bd78…](https://stellar.expert/explorer/testnet/tx/d2ee1a35bd780f9b1e53d6bccdd6c70ddd639c9713fdc196be72f7e3dc15b845) | AttestationCapExceeded #32 (proved 10 USDC total cap); status=FAILED; HostError: Error(Contract, #32) |
| report signature for other router | BLOCKED | [a60cb5450fec…](https://stellar.expert/explorer/testnet/tx/a60cb5450fec2b4467dbfad9737477d4bf9dc52bcd2bb9ed6401f08f4d64d9f6) | ML-DSA-65 host trap CAP-87 (network/router-bound); status=FAILED; HostError: Error(Crypto, InvalidInput) |
| USDC depeg 0.95 (test reader) | BLOCKED | [0c96ef23ab18…](https://stellar.expert/explorer/testnet/tx/0c96ef23ab1855bf022a2efca4f115fcc243d4eb5426dcc963169b569df18302) | PegBroken #19 via labeled test peg reader CCDC6IVCD6AAI73CL7XBM3NLFIVVHIHY55CILQ6KPCLLZIJNIZOAT44X returning 0.95; status=FAILED; HostError: Error(Contract, #19) |
| admin propose treasurer rotation | PASS | [2abf89ad5eab…](https://stellar.expert/explorer/testnet/tx/2abf89ad5eab7c7f639f8d92ad4c2d09267417b5338f5aa52b281b6358275b52) | proposal 1 by 2-of-2 multisig admin, 48h timelock, nothing changed yet |
| admin execute rotation before delay | BLOCKED | [9488e2e40517…](https://stellar.expert/explorer/testnet/tx/9488e2e405178d16f30792e9976dca68b8ea791976a83f0661ef4ae30dd1503a) | AdminChangeTooEarly #29 |
| guardian veto rotation | PASS | [4ca780fa8c64…](https://stellar.expert/explorer/testnet/tx/4ca780fa8c645df286e81b0c1129034491ba3bc6943be439cf930ec004e7022f) | separate guardian key vetoed the pending rotation |
| admin execute vetoed rotation | BLOCKED | [6395d3d90fc8…](https://stellar.expert/explorer/testnet/tx/6395d3d90fc8bbd79201d60e8b2f1b13cacf2a0a2c25da916b5852e3cb0f5217) | AdminChangeNotFound #28, veto cannot be overridden by admin |
| recovery propose (timelocked) | PASS | [e824deeb32fa…](https://stellar.expert/explorer/testnet/tx/e824deeb32faa43bbd82ebf6c2efb05234e56b8d71bad7700d100bb83686f0d2) | proposal 1, 0.1 USDC to deployer, execute_after 1798592230 (48h delay), nothing moved |
| recovery execute before delay | BLOCKED | [558f43bb5a4f…](https://stellar.expert/explorer/testnet/tx/558f43bb5a4f6bdce9901cbb9378e5cea58020356a0621698548f11b3316c825) | RecoveryTooEarly #27 even with valid treasurer signature |
| recovery cancel | PASS | [c73b3e7abadc…](https://stellar.expert/explorer/testnet/tx/c73b3e7abadc2317d4205dc94adb76c2f7be4e2792863d542d70c6fbe92a589f) | proposal 1 cancelled before execution |
| axelar unapproved execution | BLOCKED | [0x28c9b8f655…](https://sepolia.basescan.org/tx/0x28c9b8f65580300188205ed49b0272d66df882e3affe9fea4bee076051b30f47) | gateway validateContractCall false; status=0 |
| layerzero untrusted sender | BLOCKED | [0x18eff07679…](https://sepolia.arbiscan.io/tx/0x18eff076790568c11d41d2061bae2df580a51a0d0f2ac5b49435ca9ef8900533) | only endpoint may call lzReceive; status=0 |
| matrix vault deployed | PASS | [0xcbcfc70693…](https://sepolia.basescan.org/tx/0xcbcfc70693036aa61577a38616c09e2bda395bb95c45bac1ad85ead5dc9831ed) | ScrubVaultV2 0xF7f8604861266495E1b75cC63613117AE6566753 |
| vault credit position | PASS | [0x6624dddaea…](https://sepolia.basescan.org/tx/0x6624dddaeae3878230a7d5ec7d9f52970c6307d43c755e704de558d7a1d75c86) | 0.20 USDC commitment position in matrix vault |
| vault withdraw wrong proof | BLOCKED | [0xa2d6b95b10…](https://sepolia.basescan.org/tx/0xa2d6b95b10f9609ed30e61c6df6537c346a6528190b184fd5d596c0d7e5eb448) | Groth16 verifier rejects; status=0 |
| vault withdraw with proof | PASS | [0x75d9ed88d1…](https://sepolia.basescan.org/tx/0x75d9ed88d15b0d70e1191af4d6ee69f876b8f36fd885bd442d849fac895d530e) | payout 200000 USDC base units to deployer |
| vault nullifier reuse | BLOCKED | [0xcd6149b0de…](https://sepolia.basescan.org/tx/0xcd6149b0dee6620896772efc4e2fa7a94971669b8edf89e7d68146731f4eab1d) | nullifier already consumed; status=0 |
| yield accrual read-back | PASS | no tx exists (see detail) | totalAssets 940000 -> 940001 blocks 77488033->77488137 2026-12-28T00:57:54.579Z -> 2026-12-28T00:58:15.341Z, supplyRateRay 12479533058618503232238028 |
| attest valid 2-of-3 | PASS | [8ff1301cba3b…](https://stellar.expert/explorer/testnet/tx/8ff1301cba3b52461bc7bb9624ddac349959d7d584e39efa4ad4825d77262ae4) | 2 distinct ML-DSA-65 attestor signatures + Groth16 proof, epoch 1, CPU 40.5M |
| valuation quorum + peg gate pass | PASS | [296336299da1…](https://stellar.expert/explorer/testnet/tx/296336299da1f987cf54becb918327722d2ded9b34fa25862b8f7e07c60e8f30) | USDC/USD peg 2-of-2 in band (primary), BTC/USD NAV quorum 3-of-3 agreeing, read inside route |
| route CCTP burn | PASS | [296336299da1…](https://stellar.expert/explorer/testnet/tx/296336299da1f987cf54becb918327722d2ded9b34fa25862b8f7e07c60e8f30) | 1 USDC burned on Stellar after all gates, nonce 1, route ID 32d366b6… |
| CCTP mint into vault | PASS | [0xaca112f8c2…](https://sepolia.basescan.org/tx/0xaca112f8c2ea76876e1946d8be72cd54366cabbdf8baf0208ce6054324f4bb7b) | 0.94 USDC minted directly into headline ScrubVaultV2, fee 0.06 USDC, gas payer 0xaa4e98fAED1116034a11526824F2b2460F5a066C |
| vault credit headline route | PASS | [0x5bea32fd22…](https://sepolia.basescan.org/tx/0x5bea32fd22968abe24f223854a974bf79190693e0c5cc172112bd9ee4ff4b65d) | 0.94 USDC credited in headline vault, same route ID as burn/mint, principal 940000 shares 940000 active |
| Aave supply | PASS | [0x84fb2663c7…](https://sepolia.basescan.org/tx/0x84fb2663c74e1d147f3b67ab4e1ca24167addcdf7836bba49adcf40495771f03) | 0.94 USDC supplied to Aave v3 legacy market, same route ID |
| axelar send | PASS | [82c0b5e7ee22…](https://stellar.expert/explorer/testnet/tx/82c0b5e7ee2234f552b9e661686a85a195a0dfe30198b1be5f1d3ed97142f4ff) | headline route ID GMP message from Stellar adapter |
| axelar approve | PASS | [0x10c912e07b…](https://sepolia.basescan.org/tx/0x10c912e07b459601e8d7b651aac08a836a874194ee6f0bb973304ffc92058f64) | headline route approved on Base Sepolia gateway |
| axelar execute | PASS | [0x5dd6b01e72…](https://sepolia.basescan.org/tx/0x5dd6b01e7275a742ca3c3c3c2f4354f2a66ee8b88ec1e3b4e7342e260f0f3cc6) | executed on receiver, executedCount=1, lastRouteId=0x32d366b6… |
| layerzero send | PASS | [eeb3cde2b5b7…](https://stellar.expert/explorer/testnet/tx/eeb3cde2b5b74ddbe0c6851842c60d5a8c0b3d1700a88f4b5a4d8c755906ff8f) | headline route ID EndpointV2 send, nonce 1 |
| layerzero deliver | PASS | [0x77ab3fc071…](https://sepolia.arbiscan.io/tx/0x77ab3fc07109b285c4221592fd38858593ffae5abb450a2efc98d75e384af6e2) | delivered to Arbitrum Sepolia receiver, receivedCount=1 |

## How it works

**Transaction 1, attest.** The router checks a 2-of-3 threshold of distinct attestors, each active in the registry, verifies each ML-DSA-65 report signature, rejects a replayed or older epoch (`EpochReplay` #24) and a signed minimum reserve ratio below 10000 bps (`ReserveRatioTooLow` #25), checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry. A failed attestation does not consume its epoch.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the USDC/USD peg gate and BTC/USD oracle quorum, checks the reserve account still holds enough of the reserve token (labeled SCRUBRES test token on testnet) priced by that quorum to cover `max_total_amount` x `min_ratio` (`ReserveShortfall` #34), and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). Axelar and LayerZero carry the same route ID as an audit trail only; no tokens move over either rail. Detail in [docs/DETAILS.md](DETAILS.md).

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.
