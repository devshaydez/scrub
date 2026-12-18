# Scrub

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Scrub is a proof-gated cross-chain treasury router on Stellar, built for Stellar Hacks: Full Orbit. Four on-chain gates must pass before USDC burns through Circle CCTP on Stellar and mints into a yield vault on Base Sepolia.

## Who it is for

The treasurer of a tokenized fund, who must show that reserves cover liabilities before capital moves. Normally that control is a report and an approval that people check. In Scrub the transfer itself refuses to run unless the reserves proof, the oracle quorum, the signatures and the treasury policy all check out.

## It works: live on testnet

Everything below happened on public testnets on 18 Dec 2026. Each row links to an explorer.

| Step | Result | Evidence |
|---|---|---|
| Attest | Groth16 reserves proof and ML-DSA-65 report signature verified on-chain, 34.7M of 100M CPU | [tx](https://stellar.expert/explorer/testnet/tx/2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2) |
| Oracle quorum | 3 of 3 fresh and agreeing on BTC/USD: Reflector 45783.95, RedStone 45748.41, Chainlink 45747.38 (4.1M CPU) | live read, recorded in `deployments.json` |
| Route over real CCTP | Quorum, ML-DSA-65 route signature and policy checked, then 5 USDC burned on Stellar (11.3M CPU) | [tx](https://stellar.expert/explorer/testnet/tx/745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de) |
| Mint on Base Sepolia | Circle minted 4.94 USDC (fee taken from the minted amount) | [tx](https://sepolia.basescan.org/tx/0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0) |
| Vault credit | 4.94 USDC held by ScrubVault, credited to the route ID | [tx](https://sepolia.basescan.org/tx/0xa123c956a523e690906f9d5a39ca95da9fc810d2b9461c7832440198c74e471c) |
| Attack lab | 9 of 9 bad routes blocked, each by a named gate | [table below](#attack-lab) |

Contracts on Stellar testnet:
[router](https://stellar.expert/explorer/testnet/contract/CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK),
[quorum](https://stellar.expert/explorer/testnet/contract/CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ),
[attestor registry](https://stellar.expert/explorer/testnet/contract/CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH),
[mock rails](https://stellar.expert/explorer/testnet/contract/CDH432YSYCVKQ23AAS3ZRMVDYUCUPUHZHLLXGC5RZPCJDS5RNHJ2WGV5),
[ML-DSA spike](https://stellar.expert/explorer/testnet/contract/CDLKORZZ6IKRJRSOKSI3YGMGRGMGVVTHDGOUQWFWSZGCEYHBJEIUNBOU).
Base Sepolia:
[ScrubVault](https://sepolia.basescan.org/address/0xB0896bc89c2292ee22089c87164A48ede14ec9ac),
[ScrubPositionVerifier](https://sepolia.basescan.org/address/0x69314764724E568275f06167F252a4A1D8151f5A).
Every ID and hash is also in [`deployments.json`](deployments.json), with the full record in [STATUS.md](STATUS.md).

## Check it yourself

You do not need to deploy anything. With Node 24:

```sh
git clone https://github.com/devshaydez/scrub && cd scrub
(cd cli && npm ci)
node cli/bin/scrub.js verify
```

`verify` re-checks the router and the route transaction from public Stellar data. Run it before anything that deploys, because `make deploy-testnet` replaces `deployments.json` with your own deployment.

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

`make attack` runs nine bad routes against the live testnet contracts. Most run as simulations; the pause and staleness scenarios briefly change Scrub's own admin config and restore it.

| Bad route | Blocked by | Result |
|---|---|---|
| Reserves below liabilities | Reserves circuit | No valid proof can be generated (constraint fails at proving time) |
| Proof for a different report | Commitment binding | `CommitmentMismatch` #3 |
| Valuation no oracle agrees with | Oracle quorum | `QuorumFailed` #4 |
| Stale oracle readings | Oracle staleness limit | `StaleOracle` #5 |
| Flipped bit in treasurer signature | ML-DSA-65 verify | Host trap (`Crypto, InvalidInput`) |
| Replayed nonce | Replay protection | `NonceUsed` #6 |
| Expired authorization | Expiry check | `Expired` #7 |
| Amount over the cap | Policy limit | `PolicyLimit` #8 |
| Route while paused | Circuit breaker | `Paused` #9 |

ML-DSA-65 verification traps on a bad signature instead of returning an error code, so that row shows a trap rather than a numbered error.

## How it works

**Transaction 1, attest.** The router checks the attestor is active in the registry, verifies the ML-DSA-65 report signature, checks the proof's public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

**Transaction 2, route.** The router checks the attestation is fresh, the nonce is unused and the request unexpired, verifies the treasurer's ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the oracle quorum, and only then calls the rail. Every gate decision emits an event.

The split keeps each transaction well inside Soroban's 100M CPU limit (34.7M and 11.3M measured). On the destination chain, the vault credits shares per route ID once the CCTP mint lands, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and a nullifier.

## Scope: real, mocked and not claimed

| Component | Status |
|---|---|
| Soroban contracts (attestor registry, quorum, router), Circom Groth16 circuits, ML-DSA-65 authorization | Real, on testnet |
| Circle CCTP rail, Stellar burn to Base Sepolia mint | Real |
| Oracle quorum | Real: Reflector, RedStone and Chainlink, all free to read |
| Destination vault, share accounting | Real, deployed on Base Sepolia |
| Axelar and LayerZero rails | **MOCKED**. They record a deterministic transfer ID and move no funds |
| Vault yield | **Simulated** |
| Pyth reader | Built behind the shared oracle interface, **unverified** (feed access needs a paid subscription), not in the quorum |
| DIA and Band readers | Built behind the interface, not in the quorum: their testnet instances no longer exist ([details](STATUS.md)) |

An unavailable oracle counts as no reading, never as agreement. The whole project runs on free testnet resources.

Two details worth knowing before you read the transactions:

- The CCTP mint first landed in a placeholder address because the vault was not yet deployed. After deployment the 4.94 USDC was transferred into the vault and then credited to the route ID. A mint delivered straight into the vault is not yet demonstrated.
- The oracle gate validates a valuation price (BTC/USD), the one all three free feeds serve. It is not a USDC depeg check.

What Scrub does not claim:

- **Not quantum-private.** ML-DSA-65 provides post-quantum authentication. Groth16 on BN254 is not post-quantum, so balance privacy would not survive a large quantum computer.
- **The proof is only as honest as the attestor.** It shows the attestor's stated balances cover liabilities, not that those balances are true on any chain. That is why the attestor is registered and its report is signed.
- **Hackathon-grade trusted setup**, single contribution, disclosed in [circuits/README.md](circuits/README.md).
- **Commitment-based positions, not private yield.** Which depositor owns which position is hidden. Total assets, total shares and transaction hashes are visible.

## Run your own deployment

Prerequisites: Rust with the wasm32v1-none target, stellar-cli v30 or newer, Node 24, circom 2.2.x.

First, decode the binary artifacts. The proving keys, witness wasm files and design PDF are stored as base64 text (`<path>.b64`); this restores each one and checks its sha256 against `scripts/artifacts.sha256`. Without it, proofs cannot be generated against the deployed router.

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
make demo            # setup, quorum, attest, authorize, mock-rail route (MOCKED)
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

`make demo` routes through the mocked rail. The real CCTP route is the one recorded in the table at the top.

Tests: 14 contract, 19 CLI, 43 circuit, plus the EVM vault suite.

## Layout

- `contracts/` Soroban workspace: common (types, message layouts, Groth16 verify), attestor-registry, quorum, router, mock-rails, spike.
- `circuits/` Circom reserves and position circuits, setup, proof helpers.
- `cli/` Scrub CLI: keygen, attest, route, demo, verify, attack.
- `dashboard/` Static dashboard over deployments and contract events.
- `evm/` Destination vault on Base Sepolia, CCTP mint relayer script.
- `scripts/` Deploy, demo, attack lab and oracle spike scripts.
- `STATUS.md` Full record of what is proven, mocked and unverified.

This repo was created during the Stellar Hacks: Full Orbit window. Test keys only; no private keys are committed.
