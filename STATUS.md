# Scrub status

Updated: 18 Dec 2026, build day 1. Honest labels only: a component is Real only when a test, deploy or tx hash below proves it. Product name: Scrub. Repo: https://github.com/devshaydez/scrub (do not push until verified code and write access confirmed).

Deadline: Tue 29 Dec 2026 21:00 WAT. One line: no stablecoin leaves the treasury unless reserves are proven and oracles agree.

## Proven

- Toolchain in VM: rustc/cargo 1.100.1, wasm32v1-none, stellar-cli 30.1.0, circom 2.2.3, node v24.22.1. Note: stellar-cli cannot reach RPC through this VM proxy; scripts use the Node SDK, which can. Wasm builds use `stellar contract build`.
- ML-DSA-65 native verify on live Stellar testnet: spike contract CDLKORZZ6IKRJRSOKSI3YGMGRGMGVVTHDGOUQWFWSZGCEYHBJEIUNBOU, deploy tx 6fee625d1c7188e50a58f84c656850824cbf45e43f10d4f4df999ed012e464c8, verify tx 056df0cda821328ae8cd301fdbbeadb62cb317362de781987b494f25cf82e904, result true, CPU 3,196,685 instructions of 100M budget. Empty FIPS 204 context matches noble signer. Flipped-bit signature traps in unit test (CAP-87, no error code).
- Soroban contracts compile to wasm (registry 2.9KB, mock-rails 1.9KB, quorum 10.2KB, router 18.3KB, spike 4.4KB) and 14 contract tests pass: spike 3, registry 1, mock-rails 1, quorum 5, router 4. Router tests prove inactive attestor, commitment mismatch after valid signature, bad proof, pause. A real hole was found and fixed: all-zero proof/VK infinity points satisfied pairing; verifier now rejects infinity and off-curve G1 points.
- Oracle quorum, all free to read, no paid subscription (Shay direction 18 Dec 2026): live readers are Reflector + RedStone + Chainlink on BTC/USD valuation. Checked same day: Band testnet CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF archived (Storage MissingValue, instance absent), DIA archived (same), Pyth needs paid subscription so reader kept unverified and out of quorum. Chainlink Data Feeds proxy CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4 is free to read; BTC/USD data_id 01a0b4d920000332000000000000000000000000000000000000000000000000 returned 45747.37 (18 decimals, round 2555, 24h heartbeat so staleness bound 25h). No USDC/USD Chainlink testnet feed id was found, so valuation asset switched from USDC/USD to BTC/USD, which all three free readers serve. Live quorum read 18 Dec 2026: 3-of-3 fresh and agreeing (Reflector 45783.95, RedStone 45748.41, Chainlink 45747.38), CPU 4,096,889. Reflector SEP-40 14 decimals; RedStone 8 decimals, ms timestamps, 1-2h testnet heartbeat so staleness default 3h. Trade-off recorded honestly: BTC/USD valuation gates reserve valuation sanity; it is not a USDC depeg gate.
- CLI built, Scrub branding, 19/19 CLI tests pass. Dashboard code kept untouched as placeholder data wiring per Shay direction 18 Dec 2026; he will supply the UI, deployments.json is the data contract it will consume. No dashboard design work.
- Circuits: 43/43 tests pass. Reserves 2,199 constraints, prove ~1.3s; position 1,188 constraints, prove ~0.5s. Trusted setup single-contribution hackathon-grade, disclosed in circuits/README.md. Proving artifacts matching deployed VK committed.
- Full gate flow on live testnet: registry `CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH`, quorum `CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ`, router `CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK`, mock rails `CDH432YSYCVKQ23AAS3ZRMVDYUCUPUHZHLLXGC5RZPCJDS5RNHJ2WGV5`. Attest tx `2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2` (Groth16 + ML-DSA, CPU 34.7M). Mock-rail route tx `1dc86e049e4af77982b5cef390196addc88c640f9519a4ec415022fe331f2d2f` (MOCKED Axelar, CPU 6.5M).
- Real CCTP leg: router funded with 10 testnet USDC bought on SDEX with friendbot XLM (trustline tx `86d80d495d8b3af1433a8b4553279167b1e97c99200fc013e135ee31d40c3955`, swap tx `2597490b0b3fb771c0a6936302c5d3bc99d2d332d06fcded9b987ed05c8cf722`, transfer tx `dd86196023c8e0686e5d67337e246e7a234d174a0aa8212e52cf471fd1fd8600`; Circle faucet is captcha-only, no API). Route burned 5 USDC, tx `745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de`, CPU 11.3M, route id `064fc41f4219c53af599b4f07b5bfb4aa27db9ea1733664555ffa78d5b02631e`. Circle Forwarding Service minted 4.94 USDC on Base Sepolia, tx `0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0`, attestation complete. Mint recipient is an EOA placeholder, not the vault contract.
- Attack lab on live testnet: 9/9 blocked by a named gate (scripts/attack.mjs, results in deployments.json attacks).
- Standalone verifier `node cli/bin/scrub.js verify` passes all public-data checks against router and CCTP burn tx.
- EVM vault: 15 local tests pass with MOCKED verifier; real snarkjs Groth16 verifier integrated as ScrubPositionVerifier with creditRoute + withdrawWithProof + nullifier single-use test using the real route id and 4.94 USDC amount. Vault not deployed on Base Sepolia: no free ETH faucet access at build time, labeled local-only.

## Mocked (labeled MOCKED in code, CLI, dashboard and README)

- Axelar rail, LayerZero rail: deterministic transfer ID, no funds move.
- Vault yield accrual: simulated, labeled simulated.
- MockPositionVerifier in evm tests only, labeled MOCKED.

## Unverified / in progress

- DIA testnet oracle CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4: instance entry absent on testnet when checked 18 Dec 2026 (archived or gone, simulation returns Storage MissingValue, no restore preamble). DIA reader is built; unavailable counts as no reading, never agreement. DIA reader kept behind the interface, not in live quorum; Chainlink is the third live reader.
- Pyth reader: built behind the shared interface, returns honest errors; feed access needs a subscription, not yet proven with a live payload. Pyth verifier testnet CAYFT5JE3UQTKT4Q6ZOZK4FXVYVT6RE3MFC7STA4UB6WAEGBT65MRU52 is configured but no paid subscription will be bought; whole project stays free.
- Destination vault deployment on Base Sepolia: not deployed, blocked only on free testnet ETH. Checked 18 Dec 2026: deployer EOA 0x019970D2757BDcEEbe586aa2918c342cc3786fC5 holds the 4.94 minted USDC but 0 ETH on Base Sepolia and 0 on Sepolia. Every free route needs a human click or login this VM cannot pass: Terra faucet (0.002 ETH, no account/mainnet, Cloudflare Turnstile) and faucets.dev (Turnstile) need one human click; Alchemy/Chainstack need mainnet ETH the EOA does not have; Coinbase CDP needs a developer account; Superchain needs GitHub sign-in + reCAPTCHA; Chainlink needs wallet + captcha; QuickNode API claim returned empty (bot check); ethfaucet needs BringID; Bware returned 530 and LearnWeb3 503 from this VM; Ethereum Ecosystem faucet is gone; pk910 Sepolia PoW is captcha-gated at session start; Pimlico/Candide/Stackup public bundler-paymaster endpoints were unreachable through this VM proxy; x402 faucet APIs are paid and ruled out. Full list in deployments.json destinationVaultDeploy. One click unblocks it: claim at https://faucet.terrawallet.us/base-sepolia to 0x019970D2757BDcEEbe586aa2918c342cc3786fC5, then `cd evm && DEPLOYER_PRIVATE_KEY=<testnet key> npm run deploy-and-credit:base-sepolia` deploys verifier + vault, transfers the 4.94 USDC EOA -> vault, credits the real route id and reads back the position. Script refusal paths verified (no env, zero balance). Until then share crediting is proven locally only and labeled as such.
- CLI attest/route submission via stellar-cli: not the proven path (stellar-cli cannot reach RPC in this VM); proven path is scripts/demo.mjs via Node SDK. CLI verify/attack/demo/keygen work; attack results recorded in deployments.json.
- GitHub push: not done. Repo devshaydez/scrub exists with stub README; push only after verified code and write access confirmed. No DoraHacks submission made.

## Contract IDs and tx hashes

- Spike: CDLKORZZ6IKRJRSOKSI3YGMGRGMGVVTHDGOUQWFWSZGCEYHBJEIUNBOU
- Attestor registry: CD7EVZI2R5TH7LCCB4XJIWUP52VQGR3GPJZBPX5XJKKSA52CTK3V7CEH
- Quorum: CCORQKDT6PNN7ECJYLWEOFQP4MXYXNANDJ766UIHJ3SQM64YVNDSIWJQ
- Router: CCVNR346WVHLR6CGU5VEGQJLO7GCZVCAHF3N75V3TPRZSPQHZCIZ7JZK
- Mock rails: CDH432YSYCVKQ23AAS3ZRMVDYUCUPUHZHLLXGC5RZPCJDS5RNHJ2WGV5
- Attest tx: 2e0204a7b0b974f4358a915cdfa6a31c658a34be8e62f57cc38e204028d309e2
- Mock-rail route tx: 1dc86e049e4af77982b5cef390196addc88c640f9519a4ec415022fe331f2d2f
- CCTP burn tx: 745e68f96c7eb8dc57315fa3e9815653c6f0b9b366e77bac62c3cbd35f64d7de
- CCTP mint tx (Base Sepolia): 0x23ddd7f89639fbc5847745be94f0984808ec652613a44f2eba6e0728588c64c0
- Deployer (testnet, friendbot): GACBI4CTLJRQTW4AC2NWKSVJTK6IH35J4XGS6FYZUUETXJV5RL72HY5S
- Machine-readable record: deployments.json

## DIA/Band archived: restore investigation (18 Dec 2026)

Shay asked whether archived DIA/Band matter and whether they can be restored. Findings, checked live:
- DIA CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4 and Band CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF: simulation of their read functions returns HostError Storage MissingValue with NO restore preamble, and getLedgerEntries for the contract instance returns 0 entries. RestoreFootprint needs the archived ledger keys, which RPC simulation normally supplies as a restore preamble when an entry is merely archived. No preamble means there is nothing restorable through RPC: the instances are gone from this testnet (testnet resets wipe state), not just TTL-expired.
- Even if an entry could be restored, the price inside would be whatever the publisher last wrote before disappearing. DIA/Band publishers are not updating these testnet instances, so a restored reading would be stale and our own staleness gate would reject it. Restoring them would prove nothing about live oracle agreement.
- They are not important to the point. The point is 2-of-3 agreement across independent providers, and the live quorum is three independent providers, all free to read: Reflector (Stellar ecosystem oracle network, SEP-40), RedStone (multi-feed adapter), Chainlink (Data Feeds proxy, SDF-subsidised via Chainlink Scale). Live 3-of-3 fresh and agreeing recorded 18 Dec 2026: Reflector 45783.95, RedStone 45748.41, Chainlink 45747.38 BTC/USD, quorum CPU 4,096,889.
- DIA, Band and Pyth readers stay behind the shared interface labeled archived/unverified. Pyth needs a paid subscription, which Shay ruled out; whole project stays free.
