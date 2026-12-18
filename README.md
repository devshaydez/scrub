# Scrub

No stablecoin leaves the treasury unless reserves are proven and oracles agree.

Scrub is a proof-gated cross-chain treasury router for the treasurer of a tokenized fund who must show reserves cover liabilities before capital moves. Built for Stellar Hacks: Full Orbit. Repo: https://github.com/devshaydez/scrub

## The gate matrix

A transfer moves only if all four gates pass, in two transactions. Each gate closes a hole the others cannot.

| Gate | What must be true | Hole it closes |
|---|---|---|
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestor signed, bound by a Poseidon commitment, without revealing balances | A signed report alone asks you to trust the numbers. A proof alone can be for a different report than the one approved. Binding the proof to the signed commitment closes both |
| 2. 2-of-3 oracle quorum on the valuation price | Reflector, RedStone and Chainlink are read free on Stellar testnet; at least 2 fresh readings must agree with the report valuation price (BTC/USD) within a deviation band | One oracle can be stale, wrong or manipulated. A quorum means one bad feed is outvoted, and a bad valuation stops the route |
| 3. ML-DSA-65 attestor and treasurer authorization | The attestor signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry), both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain-separated signatures with nonce and expiry stop replay and parameter swapping, with authorization that survives quantum risk |
| 4. Policy limits and circuit breaker | Per-route cap, allowlisted destinations and vaults, pause switch, distinct error per failed check | Even a valid, approved route must stay inside treasury policy, and operators need one switch that stops everything |

All four pass, then Scrub burns USDC through Circle CCTP on Stellar (domain 27) and mints into a yield vault on Base Sepolia (domain 6), where shares are credited per route ID.

Single-gate approaches each leave a hole: oracle-only pricing never proves reserves; signature-only authorization trusts whoever signed; proof-only reserves checks never confirm the valuation price or who approved the transfer. Scrub requires all of them before money moves. The attack lab is the evidence: each bad route is blocked by a named gate, with the expected error or host trap shown per scenario.

## Honest status

Real, mocked and unverified are labeled exactly. The current table with contract IDs and transaction hashes lives in [STATUS.md](STATUS.md) and is updated only when a test, deploy or transaction proves a claim.

- Real: Soroban contracts (attestor registry, quorum, router, mock rails), Circom Groth16 circuits, Circle CCTP rail, destination vault share accounting.
- MOCKED, labeled everywhere: Axelar rail, LayerZero rail. They record a deterministic transfer ID and move no funds.
- Simulated, labeled simulated: vault yield accrual.
- Everything is free: friendbot, testnet faucets and free oracle reads only, no paid subscriptions. Pyth reader is built behind the shared interface but unverified and not in the live quorum because Pyth feed access needs a paid subscription. DIA and Band testnet instances are gone when checked on 18 Dec 2026: simulation returns Storage MissingValue with no restore preamble and the instance ledger entry is absent, so there is nothing RestoreFootprint can restore through RPC, and any restored price would be stale because those publishers stopped updating testnet. Their readers are kept behind the interface, labeled archived; an unavailable oracle counts as no reading, never as agreement. The live quorum is three independent providers (Reflector, RedStone, Chainlink), recorded 3-of-3 fresh and agreeing on BTC/USD. Live quorum is Reflector + RedStone + Chainlink, all free to read.

Scrub is post-quantum-authorized and ZK-gated. It is not quantum-private: Groth16 on BN254 is not post-quantum, so balance privacy does not survive a large quantum computer. The reserves proof shows the attestor's stated balances cover liabilities; it does not prove those balances are true on any chain, which is why the attestor is registered and its report is signed. ML-DSA-65 verification traps on a bad signature (CAP-87); there is no error code for it, and the attack lab expects a trap there. The trusted setup is a hackathon-grade ceremony, disclosed in [circuits/README.md](circuits/README.md).

## Proven on testnet (18 Dec 2026)

- Contracts: router `CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK`, quorum `CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ`, attestor registry `CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH`, mock rails `CDH432YSYCVKQ23AAS3ZRMVDYUCUPUHZHLLXGC5RZPCJDS5RNHJ2WGV5`, ML-DSA spike `CDLKORZZ6IKRJRSOKSI3YGMGRGMGVVTHDGOUQWFWSZGCEYHBJEIUNBOU`.
- Attest (Groth16 proof + ML-DSA-65 report, CPU 34.7M of 100M): tx `2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2`.
- Route via MOCKED Axelar rail (quorum + ML-DSA + policy, CPU 6.5M): tx `1dc86e049e4af77982b5cef390196addc88c640f9519a4ec415022fe331f2d2f`.
- Route via real CCTP: burned 5 USDC on Stellar, tx `745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de`; Circle Forwarding Service minted 4.94 USDC on Base Sepolia (fee taken from minted amount), tx `0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0`. The mint recipient was an EOA placeholder because the vault contract is not deployed on Base Sepolia yet: that EOA holds the 4.94 USDC but 0 testnet ETH, and every free faucet checked on 18 Dec 2026 needs a human captcha/Turnstile click, a login, or mainnet ETH (list in STATUS.md). One free claim to `0x019970D2757BDcEEbe586aa2918c342cc3786fC5` at faucet.terrawallet.us/base-sepolia, then `npm run deploy-and-credit:base-sepolia` in `evm/` deploys the verifier and vault, moves the USDC in and credits this route. Until then vault share accounting, commitment positions and real Groth16 nullifier withdrawal are proven in local EVM tests and labeled local-only.
- Oracle quorum live read: 3-of-3 fresh and agreeing on BTC/USD (Reflector 45783.95, RedStone 45748.41, Chainlink 45747.38), CPU 4.1M.
- Attack lab: 9/9 bad routes blocked by a named gate on live testnet (`make attack`): reserves below liabilities, proof bound to a different report, valuation no oracle agrees with, stale readings, flipped treasurer signature (host trap), replayed nonce, expired authorization, amount over policy cap, route while paused.
- Tests: 14 contract, 19 CLI, 43 circuit, EVM vault suite; `make test` runs them all. Standalone verifier: `make verify` re-checks the router and route tx from public Stellar data.

## How it works

Transaction 1, attest: the router checks the attestor is active in the registry, verifies the ML-DSA-65 report signature, checks the proof public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

Transaction 2, route: the router checks the attestation is fresh, the nonce is unused, the request is unexpired, verifies the treasurer ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the oracle quorum, and only then calls the rail. Every gate decision emits an event.

The destination vault credits shares per route ID after the CCTP mint lands, records commitment-based positions, and supports withdrawal with a Groth16 ownership proof and nullifier. What is hidden is which depositor owns which position; total assets, total shares and transaction hashes are visible.

## Quick start

Prerequisites: Rust with the wasm32v1-none target, stellar-cli v30 or newer, Node 24, circom 2.2.x.

First step after cloning, decode the binary artifacts:

```sh
node scripts/decode-artifacts.mjs
```

The circuit proving artifacts matching the deployed verification keys (zkey and witness wasm files) and the design PDF are binary, so they are stored in this repo as base64 text (`<path>.b64`) for transport. The decode script restores each binary to its original path and verifies its sha256 against `scripts/artifacts.sha256`. Without this step the proving artifacts are missing and proofs cannot be generated against the deployed router.

```sh
cd cli && npm ci && cd ../circuits && npm ci && cd ../evm && npm ci && cd ../scripts && npm ci && cd ..
node cli/bin/scrub.js keygen --role attestor
node cli/bin/scrub.js keygen --role treasurer
make circuits        # compile circuits, trusted setup, proofs, negative tests
make build           # Soroban contracts to wasm
make test            # contract, CLI, circuit and EVM vault tests
make deploy-testnet  # deploy to Stellar testnet, writes deployments.json
make demo            # setup, quorum, attest, authorize, mock-rail route (MOCKED)
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

## Layout

- `contracts/` Soroban workspace: common (types, message layouts, Groth16 verify), attestor-registry, quorum, router, mock-rails, spike.
- `circuits/` Circom reserves and position circuits, setup, proof helpers.
- `cli/` Scrub CLI: keygen, attest, route, demo, verify, attack.
- `dashboard/` Static dashboard over deployments and contract events, with the gate matrix.
- `evm/` Destination vault on Base Sepolia, CCTP mint relayer script.
- `scripts/` Deploy and oracle spike scripts.
- `STATUS.md` Proven, mocked and unverified, with IDs and hashes.

Hackathon note: this repo was created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
