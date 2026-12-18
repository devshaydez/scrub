# Scrub

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Scrub is a CCTP-settled, proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit, with live Axelar and LayerZero message dispatch. On-chain gates must pass before USDC burns through Circle CCTP on Stellar and mints into a vault on Base Sepolia, where it is supplied to Aave and earns testnet yield.

## 30-second judge path

Copy-paste evidence, no keys and no env overrides needed:

```text
Router (Stellar testnet):    CA4IPJKMGIBRMG2EXTU7N4A4MMIYJIMR5HWLCJGYBGBKILNW2L3C6V3S
Quorum (Stellar testnet):    CC5XGRJBMOKJUPM4QT5G7HLQJTMTLD2RLAEH4ANNBMJXN53LWLFYOMIU
Attestor registry:           CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH
Vault (Base Sepolia):        0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A
Attest tx:  https://stellar.expert/explorer/testnet/tx/258c7dd207bb44d590b98f95ea072c5719afb8ff193157039597482aeac584f0
Route tx:   https://stellar.expert/explorer/testnet/tx/f073ec2b06174b1350b9b84ad814e1d9367fcd582b2f9f6926813d0c217852b4
Mint tx:    https://sepolia.basescan.org/tx/0xa0e72015a2994eee72b5ecec2abacda18ce950a58060b7e8874732df33123729
Verify:     git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify
```

`verify` uses public RPC only, needs no keys and no funds, and prints one pass or fail per check. The heavy toolchain (Rust, stellar-cli, circom) is only for a full rebuild, at the bottom of this README.

## Who it is for

The treasurer of a tokenized fund, who must show that reserves cover liabilities before capital moves. Funds already run this control today as a manual workflow: an auditor or administrator attests reserves, someone checks prices, someone signs off, often as a PDF. Scrub is cryptographic enforcement of that existing workflow. The attestor still attests, but the transfer itself refuses to run unless the reserves proof, the oracle quorum, the peg check, the signatures and the treasury policy all check out on-chain. It does not claim trustless solvency: it makes the existing attestation enforceable and auditable.

Who pays: the fund treasurer or administrator, per route or a basis-point fee on routed volume. What they buy is a compliance-grade audit trail where every gate decision is an on-chain event, instead of a sign-off chain nobody can verify after the fact. No customers or traction are claimed; this is a hackathon build.

## It works: live on testnet

Everything below happened on public testnets (Stellar testnet, Base Sepolia) on 18 Dec 2026. Each hash links to an explorer.

| Step | Result | Evidence |
|---|---|---|
| Attest | Groth16 reserves proof and ML-DSA-65 report signature verified on-chain, 33.3M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2) |
| Oracle quorum + peg gate | 3 of 3 fresh and agreeing on BTC/USD valuation, plus USDC/USD peg gate 2 of 2 in band (Reflector 0.99992, RedStone 0.99980) | read inside the route transaction below |
| Burn | 1 USDC burned on Stellar after every gate passed, peg gate included | [tx](https://stellar.expert/explorer/testnet/tx/f073ec2b06174b1350b9b84ad814e1d9367fcd582b2f9f6926813d0c217852b4) |
| Mint | 0.94 USDC minted by Circle directly into the vault (forwarding fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0xa0e72015a2994eee72b5ecec2abacda18ce950a58060b7e8874732df33123729) |
| Credit | Route credited in the vault, shares issued | [tx](https://sepolia.basescan.org/tx/0x43159f2ca739b319af4f3027c5a18cbbf4e27e8170561735e79601e68d8a2254) |
| Yield | Vault USDC supplied to Aave v3, 1.247% supply APR at supply, aToken balance read back | [tx](https://sepolia.basescan.org/tx/0x0bb0f76db9ce37089c33e5d7627a92719a963ed5af98d7399a22fe4c0586c531) |
| Axelar | Real GMP message sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, route ID recorded) | [send](https://stellar.expert/explorer/testnet/tx/fc22731700b981921f29e1f1c99cc9c7df150f7ff139c36f754070f49c07c7ef), [execute](https://sepolia.basescan.org/tx/0x702a1fb2223b3f55cbcfee7285bfbfcb440a1b8ea4fae42843b517d87ea28774), [Axelarscan](https://testnet.axelarscan.io/gmp/fc22731700b981921f29e1f1c99cc9c7df150f7ff139c36f754070f49c07c7ef) |
| LayerZero | Real message sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, scan status SUCCEEDED) | [send](https://stellar.expert/explorer/testnet/tx/3c573aebacb113e26f609ce3ca21bcaf480ec6066e968d13fc0add1b500ba303), [delivery](https://sepolia.arbiscan.io/tx/0x28a5ed502ab847774102deadc1e655b635536b7fcf2c967bdd4bf0b7120754ed) |
| Attack lab | 9 of 9 bad routes blocked, each by a named gate | [table below](#attack-lab) |
| Tests | 113 passing: 22 contract, 19 CLI, 43 circuit, 29 EVM | `make test` |

Earlier routes through the pre-peg-gate router (attest, 2 USDC burn [tx](https://stellar.expert/explorer/testnet/tx/1fc6d42cba6a0e5a65904f5aa4a0de5b644ab71df898f07973ca12ff1dc969fe), 1.94 USDC mint into the vault, Aave supply) and the first CCTP route (5 USDC burned, [tx](https://stellar.expert/explorer/testnet/tx/745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de), 10.7M CPU) and its mint ([tx](https://sepolia.basescan.org/tx/0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0)) are recorded in [`deployments.json`](deployments.json) too.

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CA4IPJKMGIBRMG2EXTU7N4A4MMIYJIMR5HWLCJGYBGBKILNW2L3C6V3S),
[quorum](https://stellar.expert/explorer/testnet/contract/CC5XGRJBMOKJUPM4QT5G7HLQJTMTLD2RLAEH4ANNBMJXN53LWLFYOMIU),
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
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestor signed, tied together by a Poseidon commitment, without revealing balances | A signed report alone asks you to trust the numbers. A proof alone could be for a different report than the one approved |
| 2. Oracle quorum + peg gate | At least 2 of 3 fresh readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price within a deviation band, AND USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01 | A manipulated or stale collateral valuation, or a depegged stablecoin, stops the route |
| 3. ML-DSA-65 authorization | The attestor signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry), both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 4. Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

The valuation price is the fund NAV input: the attestor values reserve balances in USD terms and signs that valuation price in the report; BTC/USD is the volatile collateral pair all three free feeds serve, so 3-of-3 agreement stops a route priced off a manipulated or stale collateral valuation. The USDC leg itself settles via CCTP burn and mint at par by Circle, and the peg gate separately checks USDC/USD on both free readers that serve it, failing closed with `PegBroken` #19. Chainlink has no USDC/USD testnet feed, so it is in the valuation quorum only.

Oracle-only pricing never proves reserves. Signature-only authorization trusts whoever signed. Proof-only checks never confirm the price or who approved the transfer. Scrub requires all of them.

## Attack lab

`make attack` runs nine bad routes against the live testnet contracts.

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
| USDC depeg (0.95 on both peg readers) | Peg gate | `PegBroken` #19, proven in contract unit tests with mock readers; the live route above passed the gate with both readings in band |

## How it works

**Transaction 1, attest.** The router checks the attestor is active in the registry, verifies the ML-DSA-65 report signature, checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP settles the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). The Axelar adapter sends a GMP message carrying the route ID through the real Axelar gateway to a receiver contract that validates gateway approval and records execution. The LayerZero adapter sends through the real EndpointV2 with an explicit DVN and executor configuration, delivered to a receiver on Arbitrum Sepolia. No tokens move over Axelar or LayerZero; CCTP is the settlement rail, the other two are live message dispatch.

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Scope: what is real and what is not claimed

**Real, proven by the transactions above:**
the ZK reserves proof, the 2-of-3 valuation quorum, the USDC/USD peg gate, ML-DSA-65 authorization, policy limits and circuit breaker, the CCTP burn and direct mint into the vault, share accounting, commitment positions with nullifier withdrawal, Aave v3 supply and interest, Axelar GMP approval and execution on the destination receiver, and LayerZero delivery to the Arbitrum Sepolia receiver.

Notes that are facts, not caveats on the above: Aave yield comes from its legacy Base Sepolia market because that is the market listing Circle USDC; its current market lists a faucet token and cannot take CCTP-minted USDC. LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. Pyth, DIA and Band readers exist behind the quorum interface but are not in the live quorum: Pyth needs a paid subscription, and the DIA and Band testnet instances no longer exist ([details](STATUS.md)). An unavailable oracle counts as no reading, never as agreement. The first CCTP mint landed in a placeholder address before the vault existed and was moved in afterwards; later routes minted directly into the vault.

**Not claimed:**
- Quantum-private. ML-DSA-65 gives post-quantum authentication, but Groth16 on BN254 is not post-quantum, so balance privacy would not survive a large quantum computer.
- Private yield. Positions are commitment-based, but amounts and hashes are public.
- That balances are true on any chain. The proof shows the attestor's stated balances cover liabilities, which is why the attestor is registered and signs the report.
- Mainnet readiness, an audit, or a production trusted setup. The setup ceremony is hackathon-grade and disclosed in [circuits/README.md](circuits/README.md).

Everything runs on free resources: friendbot XLM, testnet USDC bought on SDEX, free oracle reads and testnet ETH.

## Run your own deployment

Prerequisites: Rust with the wasm32v1-none target, stellar-cli v30 or newer, Node 24, circom 2.2.x.

First, decode the binary artifacts. The proving keys, witness wasm files and design PDF are stored as base64 text (`<path>.b64`); this restores each one and checks its sha256 against `scripts/artifacts.sha256`.

```sh
node scripts/decode-artifacts.mjs
```

```sh
cd cli && npm ci && cd ../circuits && npm ci && cd ../evm && npm ci && cd ../scripts && npm ci && cd ..
node cli/bin/scrub.js keygen --role attestor
node cli/bin/scrub.js keygen --role treasurer
make circuits        # compile circuits, trusted setup, proofs, negative tests
make build           # Soroban contracts to wasm
make test            # contract, CLI, circuit and EVM vault tests
make deploy-testnet  # deploy to Stellar testnet, rewrites deployments.json
make demo            # setup, quorum, attest, authorize, route
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

The evidence table above points at the recorded deployment, which stays in git history after you redeploy.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, mock-rails (local rail-selection adapter for tests), spike, common.
- `circuits/` Circom reserves and position circuits, setup, proof helpers.
- `cli/` Scrub CLI: keygen, attest, route, demo, verify, attack.
- `dashboard/` Static dashboard over `deployments.json`: gate matrix, route history, attack lab results.
- `evm/` ScrubVaultV2 on Base Sepolia with Aave v3 supply, Groth16 position verifier, Axelar and LayerZero receivers.
- `scripts/` Deploy, demo, attack, Axelar and LayerZero send, link audit.
- `STATUS.md` Full status record with IDs and hashes.
- `deployments.json` Machine-readable record of every contract, transaction and result.

This repo was created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
