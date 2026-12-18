# Scrub

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Scrub is a proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. Four on-chain gates must pass before USDC burns through Circle CCTP on Stellar and mints into a vault on Base Sepolia, where it is supplied to Aave and earns testnet yield.

## Who it is for

The treasurer of a tokenized fund, who must show that reserves cover liabilities before capital moves. Normally that control is a report and an approval that people check. In Scrub the transfer itself refuses to run unless the reserves proof, the oracle quorum, the signatures and the treasury policy all check out.

## It works: live on testnet

Everything below happened on public testnets (Stellar testnet, Base Sepolia) on 18 Dec 2026. Each hash links to an explorer.

| Step | Result | Evidence |
|---|---|---|
| Attest | Groth16 reserves proof and ML-DSA-65 report signature verified on-chain, 33.3M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2) |
| Oracle quorum | 3 of 3 fresh and agreeing on BTC/USD: Reflector 45,906.63, RedStone 45,993.77, Chainlink 46,046.84 | read inside the route transactions |
| Burn | 2 USDC burned on Stellar after every gate passed | [tx](https://stellar.expert/explorer/testnet/tx/1fc6d42cba6a0e5a65904f5aa4a0de5b644ab71df898f07973ca12ff1dc969fe) |
| Mint | 1.94 USDC minted by Circle directly into the vault (fee taken from the amount) | [tx](https://sepolia.basescan.org/tx/0xc3c42fb514e3df19da40bbf1ca11e9027952749f9c38157e7991d6a6d5a497d6) |
| Credit | Route credited in the vault, shares issued | [tx](https://sepolia.basescan.org/tx/0x8142474fd9190077f60f5f94d42cabdf9a316682f0c029135744059a7213f85e) |
| Yield | Vault USDC supplied to Aave v3, 1.247% supply APR at supply | [tx](https://sepolia.basescan.org/tx/0x45f777f4bcfe386a28d0cc7a4eb2cff5c649cdc9ff7cbe350958fc9618dd08bb) |
| Axelar | Real GMP message sent from Stellar, approved on Axelar testnet for Base Sepolia | [tx](https://stellar.expert/explorer/testnet/tx/999c64ecd6cb6bb1e0ae27326732d03755111eeb043def41c4142a4d16962077), [Axelarscan](https://testnet.axelarscan.io/gmp/999c64ecd6cb6bb1e0ae27326732d03755111eeb043def41c4142a4d16962077) |
| LayerZero | Real message sent from Stellar through EndpointV2, paid in testnet XLM | [tx](https://stellar.expert/explorer/testnet/tx/d6fbd6433f34b66fd71ef86603c075071624e6374f9b7bb62b2328f019f22d7d) |
| Attack lab | 9 of 9 bad routes blocked, each by a named gate | [table below](#attack-lab) |
| Tests | 108 passing: 20 contract, 19 CLI, 43 circuit, 26 EVM | `make test` |

The first CCTP route (5 USDC burned, [tx](https://stellar.expert/explorer/testnet/tx/745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de), 10.7M CPU) and its mint ([tx](https://sepolia.basescan.org/tx/0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0)) are recorded in [`deployments.json`](deployments.json) too.

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK),
[quorum](https://stellar.expert/explorer/testnet/contract/CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ),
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
| 2. 2-of-3 oracle quorum | At least 2 fresh readings from Reflector, RedStone and Chainlink must agree with the report's valuation price (BTC/USD) within a deviation band | One stale, wrong or manipulated feed is outvoted |
| 3. ML-DSA-65 authorization | The attestor signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry), both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 4. Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

Oracle-only pricing never proves reserves. Signature-only authorization trusts whoever signed. Proof-only checks never confirm the price or who approved the transfer. Scrub requires all of them.

## Attack lab

`make attack` runs nine bad routes against the live testnet contracts.

| Bad route | Blocked by | Result |
|---|---|---|
| Reserves below liabilities | Reserves circuit | No valid proof can be generated (circuit assertion fails at proving time) |
| Proof for a different report | Commitment binding | `CommitmentMismatch` #3 |
| Valuation no oracle agrees with | Oracle quorum | `QuorumFailed` #4 |
| Stale oracle readings | Oracle staleness limit | `StaleOracle` #5 |
| Flipped bit in treasurer signature | ML-DSA-65 verify | Host trap (CAP-87 has no error code) |
| Replayed nonce | Replay protection | `NonceUsed` #6 |
| Expired authorization | Expiry check | `Expired` #7 |
| Amount over the cap | Policy limit | `PolicyLimit` #8 |
| Route while paused | Circuit breaker | `Paused` #9 |

## How it works

**Transaction 1, attest.** The router checks the attestor is active in the registry, verifies the ML-DSA-65 report signature, checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the oracle quorum, and only then calls the rail. Every gate decision emits an event. Splitting the flow keeps each transaction well inside Soroban's 100M CPU limit.

**Rails.** Circle CCTP moves the USDC (Stellar domain 27 to Base Sepolia domain 6, with a forwarding hook so no destination gas is needed). The Axelar adapter sends a GMP message carrying the route ID through the real Axelar gateway. The LayerZero adapter sends through the real EndpointV2 with an explicit DVN and executor configuration.

**Vault.** ScrubVaultV2 credits shares per route ID once the CCTP mint lands, supplies the USDC to Aave v3, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier. Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Scope: what is real, partial and not claimed

**Real, proven by the transactions above:**
the ZK reserves proof, the oracle quorum, ML-DSA-65 authorization, policy limits and circuit breaker, the CCTP burn and direct mint into the vault, share accounting, commitment positions with nullifier withdrawal, Aave v3 supply and interest, and real Axelar and LayerZero message sends.

**Partial, stated plainly:**
- **LayerZero delivery.** The message is sent and indexed by LayerZero testnet scan, but LayerZero has no receive library configured for Stellar testnet (EID 40600) on Base Sepolia, so delivery there is blocked on their pathway configuration.
- **Axelar execution.** Axelar approved the message for Base Sepolia. The vault does not implement the Axelar executable interface, so approval is the proof, not execution on the destination.
- **Aave market.** Yield comes from Aave's legacy Base Sepolia market, the one that lists Circle USDC. Its current market lists a faucet token and cannot take CCTP-minted USDC.
- **Oracle readers.** Pyth, DIA and Band readers exist behind the quorum interface but are not in the live quorum: Pyth needs a paid subscription, and the DIA and Band testnet instances no longer exist ([details](STATUS.md)). An unavailable oracle counts as no reading, never as agreement.
- **Valuation price.** The quorum checks BTC/USD, the pair all three free feeds serve. It is not a USDC depeg check.
- **First mint.** The first CCTP mint landed in a placeholder address before the vault existed and was moved in afterwards. The fresh route in the table above minted directly into the vault.

**Not claimed:**
- Quantum-private. ML-DSA-65 gives post-quantum authentication, but Groth16 on BN254 is not post-quantum, so balance privacy would not survive a large quantum computer.
- Private yield. Positions are commitment-based, but amounts and hashes are public.
- That balances are true on any chain. The proof shows the attestor's stated balances cover liabilities, which is why the attestor is registered and signs the report.
- Mainnet readiness, an audit, or a production trusted setup. The setup ceremony is hackathon-grade and disclosed in [circuits/README.md](circuits/README.md).

Everything runs on free resources: friendbot XLM, testnet USDC bought on SDEX, free oracle reads and faucet ETH.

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
- `evm/` ScrubVaultV2 on Base Sepolia with Aave v3 supply, Groth16 position verifier, LayerZero receiver.
- `scripts/` Deploy, demo, attack, Axelar and LayerZero send, link audit.
- `STATUS.md` Full status record with IDs and hashes.
- `deployments.json` Machine-readable record of every contract, transaction and result.

This repo was created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
