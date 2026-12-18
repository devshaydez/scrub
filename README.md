# Scrub

No stablecoin leaves the treasury unless reserves are proven and oracles agree.

Scrub is a proof-gated cross-chain treasury router. Before USDC moves, a ZK proof shows reserves cover liabilities for the exact report an attestor signed, three independent oracles agree on the valuation price, and both the attestor and the treasurer authorize with post-quantum ML-DSA-65 signatures verified natively by Soroban. Then the route executes: Circle CCTP burns on Stellar and mints into a vault on Base Sepolia, where the USDC is supplied to Aave and earns testnet interest. Axelar and LayerZero adapters send real messages from Stellar testnet. Built for Stellar Hacks: Full Orbit. Repo: https://github.com/devshaydez/scrub

## Who it is for

The treasurer of a tokenized fund who must show reserves cover liabilities before capital moves, without publishing balances, and who needs every transfer authorized, priced by more than one oracle, and auditable after the fact.

## Live evidence

Everything below ran on free testnets (Stellar testnet, Base Sepolia) on 18 Dec 2026. Click any hash.

| Claim | Contract / address | Transaction |
|---|---|---|
| ZK reserves proof + ML-DSA-65 signed report verified on-chain (attest, 33,347,037 CPU instructions of 100M) | Router `CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK` ([explorer](https://stellar.expert/explorer/testnet/contract/CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK)) | [`2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2`](https://stellar.expert/explorer/testnet/tx/2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2) |
| Fresh attest, same gates, new valuation | Router above | [`75115b22723bb964d0d33dc08db955a248174ebc02fcb0e43a5aaa3961fa1980`](https://stellar.expert/explorer/testnet/tx/75115b22723bb964d0d33dc08db955a248174ebc02fcb0e43a5aaa3961fa1980) |
| Oracle quorum 3-of-3 fresh and agreeing, BTC/USD 45,906.63 / 45,993.77 / 46,046.84 (Reflector / RedStone / Chainlink, simulation CPU about 4.1M) | Quorum `CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ` ([explorer](https://stellar.expert/explorer/testnet/contract/CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ)) | Read inside the route transactions below |
| ML-DSA-65 native verify returns true (3,074,360 CPU instructions); flipped signature traps | Spike `CDLKORZZ6IKRJRSOKSI3YGMGRGMGVVTHDGOUQWFWSZGCEYHBJEIUNBOU` | [`056df0cda821328ae8cd301fdbbeadb62cb317362de781987b494f25cf82e904`](https://stellar.expert/explorer/testnet/tx/056df0cda821328ae8cd301fdbbeadb62cb317362de781987b494f25cf82e904) |
| CCTP route: 5 USDC burned on Stellar after all gates passed (10,664,063 CPU instructions) | Router above, Circle TokenMessengerMinter domain 27 | [`745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de`](https://stellar.expert/explorer/testnet/tx/745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de) |
| CCTP mint: 4.94 USDC minted on Base Sepolia (forwarding fee taken from amount) | USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | [`0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0`](https://sepolia.basescan.org/tx/0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0) |
| Fresh CCTP route: 2 USDC burned on Stellar, minted 1.94 USDC directly into ScrubVaultV2 | Vault V2 `0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A` ([explorer](https://sepolia.basescan.org/address/0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A)) | Burn [`1fc6d42cba6a0e5a65904f5aa4a0de5b644ab71df898f07973ca12ff1dc969fe`](https://stellar.expert/explorer/testnet/tx/1fc6d42cba6a0e5a65904f5aa4a0de5b644ab71df898f07973ca12ff1dc969fe), mint [`0xc3c42fb514e3df19da40bbf1ca11e9027952749f9c38157e7991d6a6d5a497d6`](https://sepolia.basescan.org/tx/0xc3c42fb514e3df19da40bbf1ca11e9027952749f9c38157e7991d6a6d5a497d6) |
| Route credited per route ID in the vault, shares issued | Vault V2 above | [`0x8142474fd9190077f60f5f94d42cabdf9a316682f0c029135744059a7213f85e`](https://sepolia.basescan.org/tx/0x8142474fd9190077f60f5f94d42cabdf9a316682f0c029135744059a7213f85e) |
| Real yield: vault USDC supplied to Aave v3 on Base Sepolia, 1.247% supply APR at supply, aToken balance read back | Aave pool `0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b`, aToken `0xf53B60F4006cab2b3C4688ce41fD5362427A2A66` | First supply 4.00 USDC [`0x697204b7343e73f014080bd5dde05deec81337a3284c7e2bccd293f010c0d79d`](https://sepolia.basescan.org/tx/0x697204b7343e73f014080bd5dde05deec81337a3284c7e2bccd293f010c0d79d), fresh route supply 1.94 USDC [`0x45f777f4bcfe386a28d0cc7a4eb2cff5c649cdc9ff7cbe350958fc9618dd08bb`](https://sepolia.basescan.org/tx/0x45f777f4bcfe386a28d0cc7a4eb2cff5c649cdc9ff7cbe350958fc9618dd08bb) |
| Axelar: real GMP message sent from Stellar testnet, approved on Axelar testnet for Base Sepolia | Adapter `CCUS4TIBHJ76677IABSB3HBKC7BGK5CPD577EMLLR43XGU3GJ562R6ON`, gateway `CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3` | [`999c64ecd6cb6bb1e0ae27326732d03755111eeb043def41c4142a4d16962077`](https://stellar.expert/explorer/testnet/tx/999c64ecd6cb6bb1e0ae27326732d03755111eeb043def41c4142a4d16962077) ([Axelarscan](https://testnet.axelarscan.io/gmp/999c64ecd6cb6bb1e0ae27326732d03755111eeb043def41c4142a4d16962077)) |
| LayerZero: real message sent from Stellar testnet via EndpointV2, paid in testnet XLM, indexed by LayerZero testnet scan | Adapter `CBPJ2FDF75KITPMCFQZYQNAFGIEA4G3NYLCVIQHXBTWGJGO52SQFXE42`, endpoint `CALTBA5S6GRJEHAXFP45LGGLKWWAF7HTZCPNUBUJF2HWWRRLQNV35AIV` | [`d6fbd6433f34b66fd71ef86603c075071624e6374f9b7bb62b2328f019f22d7d`](https://stellar.expert/explorer/testnet/tx/d6fbd6433f34b66fd71ef86603c075071624e6374f9b7bb62b2328f019f22d7d) |
| Attack lab: 9/9 bad routes blocked by a named gate, live on testnet, run twice | Router above | `make attack`, results in [deployments.json](deployments.json) |
| Tests: 108 passing (20 contract, 19 CLI, 43 circuit, 26 EVM) | This repo | `make test` |

Attestor registry: `CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH`. Position verifier (Groth16, Base Sepolia): `0x69314764724E568275f06167F252a4A1D8151f5A`. Full record with every hash: [deployments.json](deployments.json) and [STATUS.md](STATUS.md).

## Check it yourself

No keys, no funds, about a minute:

```sh
git clone https://github.com/devshaydez/scrub.git
cd scrub/cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

The verifier re-checks the deployed router, attestation, route and vault state from public Stellar and Base Sepolia data and prints pass or fail per check. `node scripts/check-links.mjs` audits every contract ID, hash and link in the docs against deployments.json.

## The gates

A transfer moves only if all four gates pass, in two transactions. Each gate closes a hole the others cannot.

| Gate | What must be true | Hole it closes |
|---|---|---|
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestor signed, bound by a Poseidon commitment, without revealing balances | A signed report alone asks you to trust the numbers. A proof alone can be for a different report than the one approved. Binding the proof to the signed commitment closes both |
| 2. 2-of-3 oracle quorum on the valuation price | Reflector, RedStone and Chainlink are read free on Stellar testnet; at least 2 fresh readings must agree with the report valuation price (BTC/USD) within a deviation band | One oracle can be stale, wrong or manipulated. A quorum means one bad feed is outvoted, and a bad valuation stops the route |
| 3. ML-DSA-65 attestor and treasurer authorization | The attestor signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry), both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain-separated signatures with nonce and expiry stop replay and parameter swapping, with authorization that survives quantum risk |
| 4. Policy limits and circuit breaker | Per-route cap, allowlisted destinations and vaults, pause switch, distinct error per failed check | Even a valid, approved route must stay inside treasury policy, and operators need one switch that stops everything |

Single-gate approaches each leave a hole: oracle-only pricing never proves reserves; signature-only authorization trusts whoever signed; proof-only reserves checks never confirm the valuation price or who approved the transfer. Scrub requires all of them before money moves.

## Attack lab

Nine bad routes, each blocked by a named gate on live testnet (`make attack`):

| Attack | Blocked by |
|---|---|
| Reserves below liabilities | ZK proof cannot be generated (circuit assertion) |
| Proof bound to a different report | CommitmentMismatch, error #3 |
| Valuation no oracle agrees with | QuorumFailed, error #4 |
| Stale oracle readings | StaleOracle, error #5 |
| Flipped treasurer signature | ML-DSA-65 host trap (CAP-87 has no error code) |
| Replayed route nonce | NonceUsed, error #6 |
| Expired route authorization | Expired, error #7 |
| Amount over policy cap | PolicyLimit, error #8 |
| Route while paused | Paused, error #9 |

## How it works

Transaction 1, attest: the router checks the attestor is active in the registry, verifies the ML-DSA-65 report signature, checks the proof public signals match the signed commitment, epoch and coverage ratio, verifies the Groth16 proof on-chain with BN254 host functions, and stores the attestation with an expiry.

Transaction 2, route: the router checks the attestation is fresh, the nonce is unused, the request is unexpired, verifies the treasurer ML-DSA-65 signature over the domain-separated route, applies policy limits and allowlists, reads the oracle quorum, and only then calls the rail. Every gate decision emits an event.

Rails: Circle CCTP moves the USDC (Stellar domain 27 to Base Sepolia domain 6, forwarding hook so no destination gas is needed). The Axelar adapter sends a GMP message carrying the route ID through the real Axelar gateway and gas service; Axelar approved it for Base Sepolia. The LayerZero adapter sends through the real EndpointV2 on Stellar testnet with an explicit DVN and executor configuration. The router also keeps a local adapter contract for rail selection in tests.

The destination vault credits shares per route ID after the CCTP mint lands, records commitment-based positions, supplies USDC to Aave v3, and supports withdrawal with a Groth16 ownership proof and nullifier. What is hidden is which depositor owns which position; total assets, total shares and transaction hashes are visible. Vault state after the fresh route: totalAssets 6.880002 USDC, 5.94 in Aave aTokens, 0.94 liquid, real accrued yield already visible in the aToken balance.

## Scope

| Real, proven by the transactions above | Adapter / partial | Not claimed |
|---|---|---|
| ZK reserves proof, oracle quorum, ML-DSA-65 authorization, policy and circuit breaker | LayerZero delivery on Base Sepolia: the message is sent and indexed, but LayerZero has no receive library configured for Stellar testnet EID 40600 on Base Sepolia (`LZ_UnsupportedEid` when setting it), so delivery there is blocked on their pathway config | Quantum-private: Groth16 on BN254 is not post-quantum. Scrub is post-quantum-authorized and ZK-gated |
| CCTP burn and mint, vault share accounting, commitment positions, Groth16 nullifier withdrawal | Axelar execution on the destination: the message was approved by Axelar for Base Sepolia; the vault does not implement the Axelar executable interface, so approval is the proof, not destination execution | Private yield: positions are commitment-based, amounts and hashes are public |
| Aave v3 supply and interest on Base Sepolia (legacy market, the one that lists Circle USDC; Aave's current Base Sepolia market lists a faucet token and cannot take CCTP-minted USDC) | Pyth, DIA and Band readers exist behind the quorum interface. Pyth feed access needs a paid subscription, DIA and Band testnet instances are archived and gone when checked 18 Dec 2026. None is in the live quorum | Mainnet readiness, audited security, or a production trusted setup. The ceremony is hackathon-grade, disclosed in [circuits/README.md](circuits/README.md) |
| Axelar GMP send and approval, LayerZero send | The first CCTP mint landed in a placeholder address before the vault was deployed, then moved into the vault and credited. The fresh route minted directly into ScrubVaultV2. Both are recorded with hashes in deployments.json | That the reserves proof shows balances are true on any chain. It shows the attestor's stated balances cover liabilities, which is why the attestor is registered and signs the report |

Valuation note: the quorum prices BTC/USD because all three free readers serve it on testnet and no Chainlink USDC/USD testnet feed was found. That gates reserve valuation sanity. It is not a USDC depeg gate.

Everything runs free: friendbot XLM, testnet USDC bought on SDEX, free oracle reads, faucet ETH. No paid subscriptions, no cards.

## Run your own deployment

Prerequisites: Rust with the wasm32v1-none target, stellar-cli v30 or newer, Node 24, circom 2.2.x.

First step after cloning, decode the binary artifacts:

```sh
node scripts/decode-artifacts.mjs
```

The circuit proving artifacts matching the deployed verification keys (zkey and witness wasm files) and the design PDF are binary, so they are stored in this repo as base64 text (`<path>.b64`) for transport. The decode script restores each binary and verifies its sha256 against `scripts/artifacts.sha256`.

```sh
cd cli && npm ci && cd ../circuits && npm ci && cd ../evm && npm ci && cd ../scripts && npm ci && cd ..
node cli/bin/scrub.js keygen --role attestor
node cli/bin/scrub.js keygen --role treasurer
make circuits        # compile circuits, trusted setup, proofs, negative tests
make build           # Soroban contracts to wasm
make test            # contract, CLI, circuit and EVM vault tests (108)
make deploy-testnet  # deploy to Stellar testnet, writes deployments.json
make demo            # setup, quorum, attest, authorize, route
make verify          # standalone re-check from public data
make attack          # every bad route must be blocked by its named gate
make dashboard       # gate status, route history, attack lab results
```

Note: `make deploy-testnet` deploys a fresh router set and overwrites deployments.json; the evidence table above points at the recorded deployment in git history.

## Layout

- `contracts/` Soroban workspace: router, quorum, attestor-registry, axelar-adapter, layerzero-adapter, mock-rails (local rail-selection adapter for tests), spike, common.
- `circuits/` Circom reserves and position circuits, setup, proof helpers.
- `cli/` Scrub CLI: keygen, attest, route, demo, verify, attack.
- `dashboard/` Static dashboard over deployments.json: gate matrix, route history, attack lab results.
- `evm/` ScrubVaultV2 on Base Sepolia with Aave v3 supply, Groth16 position verifier, LayerZero receiver.
- `scripts/` Deploy, demo, attack, Axelar and LayerZero send, link audit.
- `STATUS.md` Full status record with IDs and hashes.
- `deployments.json` Machine-readable record of every contract, transaction and result.

Hackathon note: this repo was created during the Stellar Hacks: Full Orbit window (submissions close 29 Dec 2026). Test keys only; no private keys are committed.
