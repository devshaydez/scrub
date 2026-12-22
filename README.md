# Scrub

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Scrub is a CCTP-settled, proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. On-chain gates must pass before USDC burns through Circle CCTP on Stellar and mints into a vault on Base Sepolia, where it is supplied to Aave v3 and interest accrues (read-back below).

Live dashboard: https://devshaydez.github.io/scrub/dashboard/ (four gates, headline route with explorer links, attack lab; reads `deployments.json`).

Built on Stellar's own primitives: Soroban's native ML-DSA-65 signature verification (CAP-87, Protocol 30, mainnet activated 23 Nov 2026), BN254 host functions for on-chain Groth16 proof verification (CAP-74, Protocol 25, mainnet 22 Jan 2026), and Circle CCTP on Stellar (mainnet support added May 2026, [Circle release notes](https://developers.circle.com/release-notes/cctp-2026)). Dates: [Stellar software versions](https://developers.stellar.org/docs/networks/software-versions).

## 30-second judge path

Copy-paste evidence, no keys and no env overrides needed:

```text
Router (Stellar testnet):    CAIWA2IYY2AWTIOMT4Y54HU7P2LFLXCSG36T477J2FLXFYNTF445SXI5
Quorum (Stellar testnet):    CAPFFNYHAYEOA5IEVXD5UKU3XUXC4OCL33SAN6BVDA5PXEQ5KKC5XBS3
Attestor registry:           CCUE2D5NXPIZRNYFPFKTO37JMPBSKPY3ULJ5XBA3USY7XFK2XVZELWNX
Vault (Base Sepolia):        0xb05e1ea9C1a92bfB4CB1b5255A09A16036A8043A
Attest tx:  https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1
Route tx:   https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6
Mint tx:    https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9
Credit tx:  https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6
Supply tx:  https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3
Route ID:   0x3b5f394f8902bc6ce6e8793e2c3496b09eb6c270d8e530967541629919762cca (same ID for burn, mint, credit, supply)
Verify:     git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

`verify` uses public RPC only, needs no keys and no funds, and prints one pass or fail per check. The heavy toolchain (Rust, stellar-cli, circom) is only for a full rebuild, at the bottom of this README.

## How to run

### Judge path (no keys, no funds)

Prerequisite: Node 24 only (`.nvmrc`). No environment variables are needed for `verify`; it reads `deployments.json` and public testnet RPC endpoints with built-in defaults.

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

A pass prints one `PASS` line per check (RPC health, router instance, route and attestation transactions, vault read-back, wasm and EVM code hashes) and ends with:

```text
RESULT: all public-data checks passed.
```

Any failure prints `FAIL` for that check and exits non-zero.

### Full rebuild

Only needed to rebuild or redeploy everything yourself. Prerequisites, pinned: Node 24, Rust 1.100.1 (`rust-toolchain.toml`, wasm32v1-none target), stellar-cli 30.1.0, circom 2.2.3 (circuits only), and Foundry (EVM contract work only; the recorded deployment does not need it). Proving keys and witness wasm files are committed as real binaries, so there is no decode step.

```sh
cd cli && npm ci && cd ../circuits && npm ci && cd ../evm && npm ci && cd ../scripts && npm ci && cd ..
node cli/bin/scrub.js keygen --role attestor
node cli/bin/scrub.js keygen --role treasurer
make circuits        # compile circuits, trusted setup, proofs, negative tests
make build           # Soroban contracts to wasm
make test            # contract, CLI, circuit, EVM and ops tests, plus check-links
make deploy-testnet  # fresh testnet deploy, rewrites deployments.json
make demo            # proven route path (scripts/demo.mjs route-cctp)
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

### Environment variables

None of these are needed for the judge-path `verify` command above; every one is optional with a public-testnet default, or only used by deploy, demo, ops or EVM scripts. Names only are listed in [`.env.example`](.env.example); never commit real values.

| Variable | Used for |
| --- | --- |
| `AMOUNT_STROOPS` | Demo CCTP route amount override |
| `ARBITRUM_SEPOLIA_RPC_URL` | Arbitrum Sepolia RPC for LayerZero delivery and gas bridging |
| `AXELAR_POLL_SECS` | Axelar approval polling timeout |
| `BASE_SEPOLIA_RPC_URL` | Base Sepolia RPC for vault, receivers and mint scripts |
| `DEPLOYER_PRIVATE_KEY` | Testnet EVM deployer key for vault and receiver scripts |
| `LZ_WAIT_SECS` | LayerZero delivery wait timeout |
| `PORT` | Local dashboard server port |
| `POSITION_SALT` | Vault position commitment salt for EVM credit scripts |
| `POSITION_SECRET` | Vault position commitment secret for EVM credit scripts |
| `POSITION_VERIFIER_ADDRESS` | Existing position verifier address for EVM deploy scripts |
| `RELAYER_ADDRESS` | CCTP relayer address for EVM deploy scripts |
| `RELAYER_PRIVATE_KEY` | Testnet relayer key for the CCTP mint script |
| `SCRUB_ALERT_WEBHOOK` | Webhook URL for ops alert checks |
| `SCRUB_ARB_RPC_URL` | Arbitrum Sepolia RPC override for CLI code-hash checks |
| `SCRUB_BASE_RPC_URL` | Base Sepolia RPC override for CLI vault and code-hash checks |
| `SCRUB_DEPLOYMENTS` | Path override for the deployments record the CLI reads |
| `SCRUB_HORIZON_URL` | Horizon endpoint override for the CLI |
| `SCRUB_RPC_URL` | Soroban RPC endpoint override for the CLI |
| `SCRUB_SIGNER_PORT` | Local signer service port |
| `SCRUB_SOURCE_ACCOUNT` | Source account override for CLI Stellar calls |
| `SCRUB_TREASURER_KEY` | Path to the treasurer ML-DSA-65 key file for the local signer service |
| `STELLAR_BIN` | Path to the stellar-cli binary |
| `STELLAR_CLI_VERSION` | stellar-cli version pinned in CI (workflow only) |
| `STELLAR_RPC_URL` | Soroban RPC endpoint override for deploy and demo scripts |
| `STELLAR_SECRET` | Testnet Stellar secret for deploy, demo and keepalive (CI secret; keepalive falls back to a friendbot-funded throwaway key) |
| `TARGET_CONTRACT` | Router contract override for the USDC funding script |
| `TRANSFER_USDC` | USDC amount to transfer in the funding script |
| `USDC_ADDRESS` | USDC token address override for EVM deploy scripts |
| `USDC_AMOUNT` | USDC amount wanted by the funding script |
| `VAULT_EVM_ADDRESS` | Destination vault override for the demo route |

## Who it is for

a tokenized fund holding BTC-denominated reserves and issuing USDC shares, whose treasurer moves USDC from Stellar, where the fund issues and settles, to a Base yield venue. Today that move waits on a manual sign-off chain: an administrator emails a reserves attestation as a PDF, prices are checked by hand, someone signs off, operations sends. Nothing is enforceable when money moves.

Scrub makes the transfer itself pass the gates: 2-of-3 attestors threshold-sign the report, a ZK proof shows reserves cover liabilities for that exact report, the primary USDC/USD peg gate checks the asset moving, a BTC/USD quorum checks NAV valuation of non-stablecoin reserves, and the treasurer signs the exact route. Any failure, no burn.

The gap is documented. [RedStone Research (Oct 2026, data as of 16 Oct 2026)](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs on that date, with only about 0.1% (about $4.2M) used as DeFi collateral. A different count, [Blockworks Advisory's Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026), put tokenized RWAs on Stellar at $4.10B at the end of Q3 2026 (30 Sep 2026). The two figures use different dates and counting methods, so they are not directly comparable; both show a multi-billion-dollar issued base that barely moves into DeFi. Reserve attestations for off-chain assets are periodic snapshots, and oracle products such as [Chainlink Proof of Reserve](https://chain.link/proof-of-reserve) and DIA Proof of Reserves publish reserve data onchain so contracts can react to it; the off-chain reserve itself still depends on custodian and issuer attestation. Scrub binds the transfer itself to that attestation: it refuses to run unless the proof, signatures, peg and valuation checks and policy all pass, so a treasurer gating their own outflow cannot run on a stale attestation, broken peg or unchecked valuation. Buyers are tokenized funds issuing on Stellar, such as the Spiko and Franklin Templeton funds RedStone names in its 16 Oct 2026 snapshot. Naming them describes the market, not interest: no customers, conversations or traction claimed.

The fund pays per route or a basis-point fee. No trustless solvency claim, no customers or traction claimed.

## It works: live on testnet

Everything below happened on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) on 21 Dec 2026, on a fresh redeployment after the Phase B contract fixes (rail and `min_ratio_bps` bound into signatures, bounded quorum limits, TTL self-extension, attestor possession proofs, no mock-rails or spike deployed). The previous deployment record is `deployments.v1.json` (tag `v1-final`). Each hash links to an explorer. Architecture, trust boundaries and the `deployments.json` data contract: [ARCHITECTURE.md](ARCHITECTURE.md).

| Step | Result | Evidence |
|---|---|---|
| Attest | 2-of-3 distinct attestors sign the report with ML-DSA-65, Groth16 reserves proof verified on-chain, 38.3M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1) |
| USDC/USD peg gate + NAV quorum | Primary check: USDC/USD peg gate 2 of 2 in band (Reflector 0.99979, RedStone 0.99980) on the asset moving, plus BTC/USD NAV valuation quorum 3 of 3 fresh and agreeing (Reflector 45583.83, RedStone 45533.87, Chainlink 45643.16) for non-stablecoin reserves | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate and 2-of-3 attestor threshold included | [tx](https://stellar.expert/explorer/testnet/tx/f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9) |
| Credit | 0.94 USDC credited in the fresh headline vault under the same route ID as the burn and mint (`0x3b5f394f…`, nonce 1): position principal 940,000, shares 940,000, active; totalAssets 0 -> 940,000, totalShares 0 -> 940,000 | [credit tx](https://sepolia.basescan.org/tx/0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6) |
| Yield | Credited 0.94 USDC supplied to Aave v3 under the same route ID, 1.2472% APR. Read back 2026-12-21 09:04 UTC, block 74610071: totalAssets 940,001 vs totalShares 940,000 base units, 1 base unit of interest accrued since supply at 08:53:55 UTC | [supply tx](https://sepolia.basescan.org/tx/0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3) |
| Attack lab | 15 bad routes blocked, each by a named gate (14 run by `make attack`, plus duplicate attestor signer in the evidence matrix) | [table below](#attack-lab) |
| Tests | 125 passing: 25 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops, run locally by `make test`; CI runs the same suites on every push | `make test` |


### Measured

Headline route timestamps from Horizon (Stellar) and Base Sepolia block timestamps, 21 Dec 2026 UTC. No estimates.

| Leg | From | To | Time |
|---|---|---|---|
| Attest to burn | 08:53:26Z, ledger 6363910 | 08:53:31Z, ledger 6363911 | 5 seconds |
| Burn to mint | 08:53:31Z | 08:53:38Z, Base Sepolia block 74606749 | 7 seconds |
| Mint to credit | 08:53:38Z | 08:53:50Z, block 74606809 | 12 seconds |
| Credit to supply | 08:53:50Z | 08:53:55Z, block 74606835 | 5 seconds |
| Attest to supply, end to end | 08:53:26Z | 08:53:55Z | 29 seconds |

### Fees and yield, headline route

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| CCTP fee (burned minus minted, from `deployments.json`) | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0xeA144655E1bA19c4d428569266E21a25BFad7835` (Circle forwarding relayer, from the mint transaction) |
| Vault liquid USDC, final read-back | 0 base units (all supplied) |
| Supplied to Aave, aToken balance | 940,000 base units at supply, 1.2472% APR; totalAssets 940,001 at the 09:04 UTC read-back |

Withdrawal uses a Groth16 ownership proof and a nullifier: the position
commitment hides which depositor owns which position, amounts and hashes
stay public, and no cooldown is recorded in `deployments.json`. Route
lifecycle (requested, signed, burned, CCTP pending via Circle Iris, minted,
credited, supplied) is shown on the dashboard from the same record; resume
means re-checking Iris by burn tx, never re-burning.

### Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x3b5f394f…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x3b5f394f…`) | [send](https://stellar.expert/explorer/testnet/tx/c3efcef12624ae4db1f3722b906eb1249a56075af79e3ae4201b5c5bfdb00f06), [approve](https://sepolia.basescan.org/tx/0x420d7912103413ee776d4a4d811bb7ae78286362c6e681495612fa636eee7b8f), [execute](https://sepolia.basescan.org/tx/0xa4ebc6052b05ae0446a5bb371868c2ba80d76629041e190fe3cf0cdc5575dc7f) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:3b5f394f…`) | [send](https://stellar.expert/explorer/testnet/tx/ec07bcc959fcab80fbbe45bc721f3499ff23051ff84efb08a70c9b1d63c4cd3c), [delivery](https://sepolia.arbiscan.io/tx/0xae11556a1360598e0ac82a52d038df827941ea11a2e524d7d41ec6655bef5e0d) |

The previous deployment (18-19 Dec 2026, tag `v1-final`) is recorded in `deployments.v1.json`; every hash above is from the fresh 21 Dec 2026 deployment in `deployments.json`, including wasm and EVM bytecode hashes that `verify` re-checks against live chain state.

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

## Check it yourself

No keys, no funds, about a minute. With Node 24:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

`verify` re-checks the deployed router, attestation, route, vault state and every recorded wasm/EVM runtime code hash from public Stellar, Base Sepolia and Arbitrum Sepolia data, one pass or fail per check. `node scripts/check-links.mjs` audits every ID, hash and link in the docs against `deployments.json`. Run `verify` before anything that deploys, because `make deploy-testnet` writes a new `deployments.json`.

## The four gates

A transfer moves only if all four pass, in two transactions. Each gate closes a hole the others leave open.

| Gate | What must be true | Hole it closes |
|---|---|---|
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied together by a Poseidon commitment, without revealing balances | A signed report alone asks you to trust the numbers. A proof alone could be for a different report than the one approved |
| 2. USDC/USD peg gate + NAV valuation quorum | Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price within a deviation band, for funds whose reserves are BTC or other non-stablecoin assets | A depegged stablecoin, or a manipulated or stale reserve valuation, stops the route |
| 3. ML-DSA-65 authorization | A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry, rail); attestor signatures bind `min_ratio_bps`, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 4. Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

The primary price check is the USDC/USD peg gate, because USDC is the asset leaving the treasury: Reflector and RedStone must both read fresh and inside 0.99 to 1.01, failing closed with `PegBroken` #19, while Circle CCTP redeems at par. The BTC/USD quorum is the NAV valuation check for funds holding non-stablecoin reserves: a fund with BTC-denominated reserves issuing USDC shares has a NAV that moves with BTC/USD, so the valuation price the attestors sign into the reserves report is untrusted until at least 2 of 3 oracles agree with it, and disagreement blocks the route by design. BTC/USD is the volatile reserve pair all three free feeds serve; Chainlink has no USDC/USD testnet feed, so it sits in the NAV quorum only.

Oracle-only pricing never proves reserves. Signature-only authorization trusts whoever signed. Proof-only checks never confirm the price or who approved the transfer. Scrub requires all of them.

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

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). The Axelar adapter sends a GMP message carrying the route ID through the real Axelar gateway to a receiver contract that validates gateway approval and records execution. The LayerZero adapter sends through the real EndpointV2 with an explicit DVN and executor configuration, delivered to a receiver on Arbitrum Sepolia. Axelar and LayerZero are the messaging trail, CCTP is the settlement trail, on different destination chains only because Base Sepolia has no LayerZero receive library for Stellar EID 40600; in production both trails land on the same chain once that library exists. No tokens move over Axelar or LayerZero.

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Scope: what is real and what is not claimed

**Real, proven by the transactions above:**
the ZK reserves proof, the 2-of-3 attestor threshold, the 2-of-3 valuation quorum, the USDC/USD peg gate, ML-DSA-65 authorization, policy limits and circuit breaker, the CCTP burn and direct mint into the vault, share accounting, commitment positions with nullifier withdrawal, Aave v3 supply with interest accruing (read-back above). Axelar and LayerZero messaging are audit-trail extras, proven in their section above, not settlement.

Notes that are facts, not caveats on the above: Aave yield comes from its legacy Base Sepolia market because that is the market listing Circle USDC; its current market lists a faucet token and cannot take CCTP-minted USDC. LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum ([details](STATUS.md)). The live quorum is exactly Reflector, RedStone and Chainlink for valuation, plus Reflector and RedStone for the peg gate. An unavailable oracle counts as no reading, never as agreement.

**Not claimed:**
- Quantum-private. ML-DSA-65 gives post-quantum authentication, but Groth16 on BN254 is not post-quantum, so balance privacy would not survive a large quantum computer.
- Private yield. Positions are commitment-based, but amounts and hashes are public.
- That balances are true on any chain. The proof shows the attestors' stated balances cover liabilities, which is why attestors are registered, threshold-sign the report, and one compromised attestor cannot move funds alone.
- Mainnet readiness, an audit, or a production trusted setup. The setup ceremony is hackathon-grade, disclosed with a production multi-party ceremony plan in [circuits/README.md](circuits/README.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

Known limits, stated plainly: distinct attestors are admin-registered with a possession proof at registration, so distinctness is still an admin-trust assumption (one operator could hold multiple IDs); quorum limit changes are bounded on-chain and emit events, and admin transfer is two-step, but the admin remains a trusted operator; contracts self-extend TTL on use, but an idle contract still needs a keepalive before its TTL lapses; Groth16 G1 and IC points are checked on-chain, while G2 on-curve/subgroup validation is whatever the Soroban pairing host function enforces (soroban-sdk 30 exposes no G2 check), stated in the code; the trusted setup had three phase-2 contributions by non-independent contributors (same operator/machine, `docs/CEREMONY_TRANSCRIPT.md`), not a production ceremony; mock-rails and spike contracts remain in the repo for tests but are not deployed and not wired into the router (non-CCTP rails revert `RailNotAllowed` #22). The run-your-own path is `make deploy-testnet` (fresh Stellar + EVM deploy, rewrites `deployments.json`), fund the router, then `scripts/fresh-headline-route.mjs`; `make demo` runs setup/quorum/attest and the CCTP route is `scripts/demo.mjs route-cctp`.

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
make deploy-testnet  # fresh deploy: Stellar registry/quorum/router/adapters + EVM verifier/vault/receivers, rewrites deployments.json (node scripts/deploy.mjs --fresh)
make demo            # setup + quorum + attest (scripts/demo.mjs); CCTP burn is scripts/demo.mjs route-cctp after funding the router
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

The evidence table above points at the recorded deployment, which stays in git history after you redeploy.

## Roadmap

Production path, ordered by what blocks a real treasury pilot: signer console with hardware/KMS signing, multi-party trusted-setup ceremony and audit, guardrails change management, a verified indexer, route recovery, alerting and a compliance packet. Full list in [docs/PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md). Working testnet versions live in `ops/` and on the dashboard: signer console, an indexer snapshot reader (reads recorded deployments plus live RPC balances, not a full event indexer), alert checks over recorded data, and ceremony transcript tooling; the deployed keys had three phase-2 contributions by non-independent contributors (`docs/CEREMONY_TRANSCRIPT.md`), and independent audit, independent ceremony contributors and SSO remain roadmap.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, test-peg-reader (test only), common; mock-rails and spike remain for tests and are not deployed.
- `ARCHITECTURE.md` Contracts, gate flow, rails, trust boundaries, data contract.
- `circuits/` Circom reserves and position circuits, setup, proof helpers.
- `cli/` Scrub CLI: keygen, verify, attack. The proven submission path is `scripts/demo.mjs`.
- `dashboard/` Static dashboard over `deployments.json`: gate matrix, route history, attack lab results.
- `evm/` ScrubVaultV2 on Base Sepolia with Aave v3 supply, Groth16 position verifier, Axelar and LayerZero receivers.
- `ops/` Audit packet export (`node ops/audit-packet.mjs [--csv]`), signer service, indexer snapshot reader, alert checks over recorded data, ceremony transcript tooling.
- `scripts/` Deploy, demo, attack, Axelar and LayerZero send, link audit.
- `STATUS.md` Full status record with IDs and hashes.
- `deployments.json` Machine-readable record of the headline route, contracts, artifact hashes, evidence matrix and recorded results. `deployments.v1.json` is the previous deployment record (tag `v1-final`); historical hashes in STATUS.md are listed by check-links as INFO.

MIT licensed, see [LICENSE](LICENSE). This repo was created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
