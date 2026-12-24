# Scrub: build plan for Stellar Hacks Full Orbit

> Historical document, archived; superseded by README.md and STATUS.md.

> **Historical planning document, written 18 Dec 2026 before the build.** It describes the original plan (DIA as third oracle, mocked Axelar and LayerZero rails, simulated yield). What was actually built and proven is in [STATUS.md](../../STATUS.md) and the [README](../../README.md); they supersede this file.

Checked 18 Dec 2026 against the supplied design PDF and public Stellar, Circle and hackathon sources. Nothing in this project is built or deployed yet. Every status below stays unverified until a test or transaction proves it.

## The one line

For a tokenized fund treasurer: no stablecoin leaves the treasury unless reserves are proven and oracles agree.

## Hackathon facts

- Stellar Hacks: Full Orbit, DoraHacks, open theme.
- Submissions close Tuesday 29 Dec 2026, 20:00 UTC, which is 21:00 WAT.
- Prize pool $10,000 in XLM across the top ten: $3,000, $2,000, $1,250, $1,000, $750, then $400 each for 6th to 10th.
- Required: public open source repo with a clear README, something running on Stellar testnet or mainnet with contract IDs or transaction hashes, and clear run instructions. Judges clone and run it.
- Scoring: Working product 30, Innovation 25, Market fit 25, Code quality 20. Only work done during the hackathon counts. Anything judges cannot confirm counts as not done. Ties go to Working product.
- Source document: Proof-gated treasury router full documentation, 17 pages, supplied 18 Dec 2026.

## What checked out

1. ML-DSA-65 is real on Stellar. Protocol 30 and soroban-sdk v30 expose env.crypto().ml_dsa_65_verify with a 1952 byte public key and a 3309 byte signature. Builds need stellar-cli v30 or newer.
2. Groth16 on BN254 is real on Soroban. BN254 host functions shipped in Protocol 25, extended in Protocol 26. Public reports put a full Groth16 verify around 26M to 40M of the 100M CPU budget, so the two transaction split is still the right call, and the real cost must be measured.
3. CCTP is real on Stellar testnet. Stellar is CCTP domain 27. Testnet TokenMessengerMinter is CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP and testnet USDC SAC is CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA. A burn from Stellar needs an approve transaction first, then deposit_for_burn, then Circle attestation, then receiveMessage on the destination chain. Stellar USDC has 7 decimals and CCTP messages use 6.
4. Reflector and RedStone have testnet feeds a contract can read. Reflector external CEX and DEX testnet oracle is CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63. RedStone has a testnet multi-feed adapter at CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3 covering BTC, ETH, XLM, USDC and PYUSD. DIA also has a testnet oracle.

## Four corrections to the design doc

### 1. ML-DSA failure traps, it does not return an error code
The doc designs E_BAD_REPORT_SIG and E_BAD_ROUTE_SIG. The native verifier panics on an invalid signature, like ed25519_verify. So a flipped signature bit fails the whole transaction with a host trap, not a clean contract error. The attack lab must expect a trap for signature failures and distinct error codes only for the checks the contract controls: inactive attestor, commitment mismatch, quorum, staleness, nonce, expiry, policy, paused. Claiming distinct codes for bad signatures would be a README mismatch judges can catch.

### 2. Pyth is the wrong third oracle for this schedule
Pyth on Stellar is pull based: signed updates come off chain over WebSocket or REST, receiving feeds needs a subscription, and the contract verifies through Pyth's verifier contract. That adds an API key, a relayer step and a failure mode inside the route transaction. Reflector, RedStone and DIA are all readable on testnet through SEP-40 style interfaces. Ship those three as the quorum. Put Pyth in the roadmap. Three real readers beat two real readers and one mocked reader.

### 3. Oracles cannot agree on fund NAV, they agree on a valuation price
Reflector, RedStone and DIA publish asset prices, not this fund's NAV. Comparing an attested NAV directly with oracle prices is meaningless unless the NAV is the price of a listed tokenized fund share. Fix the gate definition: the attestor report carries the valuation price used to value reserves, for example XLM/USD or USDC/USD, and at least 2 of 3 fresh oracle readings must agree with that valuation price within the deviation band. That is a check a judge can follow and a treasurer would actually want.

### 4. The vault cannot sit on Stellar if the money leaves Stellar
The doc has the router burn USDC through CCTP to another chain, then a Soroban vault records the deposit after the rail reports Delivered. Funds that minted on the destination chain cannot be deposited into a Stellar vault. Pick one coherent flow:
- Option A, recommended: destination vault is a small contract on the destination testnet, for example Base Sepolia. CCTP mints to the vault address, the CLI relayer completes the mint, then credits shares for that route ID. The verifier script checks both chains. Yield is simulated and labeled simulated.
- Option B: keep the vault on Stellar and drop the cross-chain claim to a separate CCTP proof leg. This reads as two demos stitched together and loses Innovation points.
Option A keeps the pitch true: gated on Stellar, moved cross-chain, landed in a yield position.

## Competition already visible

- CrossCheck, built for this same hackathon, already does majority oracle agreement on Stellar testnet with Reflector, RedStone and Chainlink for Blend pools. Oracle quorum alone is not new here.
- OrbitGuard published 17 Dec already does a treasury firewall with an ML-DSA-65 kill switch on Protocol 30 testnet.
- VEIL-30 already combines ML-DSA-65 and BN254 Groth16 for institutional RWA clearing, with no cross-chain movement, no yield and one oracle.
So the differentiator is the combination, stated plainly: a transfer that needs a ZK reserves proof, a 2-of-3 oracle quorum and post-quantum authorization before it can move cross-chain. No single gate is the claim.

## Scope: build everything, in proof order

Decision 18 Dec 2026: build the full 25 feature scope, no cuts. Everything is buildable and verifiable in 11 days, including the dashboard UI. Order still matters for verification: gates and demo path first so each piece is proven as it lands, then dashboard, confidential positions, mock rails and Pyth reader, all labeled honestly. Nothing is claimed until a test or transaction proves it.

Ship:
1. Attestor registry with key rotation.
2. ML-DSA-65 signed report and route authorization, domain separated, nonce and expiry.
3. Circom Groth16 reserves circuit, Poseidon commitment binding, on-chain BN254 verification.
4. Quorum contract reading Reflector, RedStone and DIA, 2-of-3, staleness and deviation band.
5. Router with two transactions, policy limits, circuit breaker, event audit trail, distinct errors where the contract controls them.
6. CCTP rail, real burn on Stellar testnet and real mint on the destination testnet.
7. Destination vault with share accounting and simulated yield, labeled.
8. CLI with one demo command, standalone verifier, attack lab.
9. Tests for every gate passing and failing, CI, README with contract IDs and transaction hashes.

Also build, after the demo path is proven:
- Dashboard over the same contract events: gate status, route history, attack lab results.
- Confidential positions circuit with nullifier withdrawal, with the hidden versus visible table stated plainly.
- Mock Axelar and LayerZero rails behind the adapter interface, labeled MOCKED in code, CLI output and README.
- Pyth reader behind the shared oracle interface. Live quorum defaults to Reflector, RedStone and DIA because Pyth feed access needs a subscription; Pyth stays labeled by its actual verified status.

Honest labels, kept from the doc: post-quantum-authorized and ZK-gated. Never quantum-private, because Groth16 on BN254 is not post-quantum. Never private yield. Yield is simulated unless a live testnet venue is proven.

## Day by day to 29 Dec

- 19 Dec: toolchain spike. Install Rust, stellar-cli v30, circom, snarkjs. One contract that verifies an ML-DSA-65 signature on testnet and one that verifies a toy Groth16 proof. Measure CPU for both. This kills or confirms the two biggest unknowns on day one.
- 20 Dec: oracle spike. Read Reflector, RedStone and DIA testnet prices for the chosen valuation asset from a contract. Confirm freshness and decimals. Pick the asset all three cover.
- 21 Dec: reserves circuit. Range checks, sum, coverage ratio, Poseidon commitment. Trusted setup, proving key, verification key hash recorded.
- 22 Dec: router transaction 1. Attestor registry, report signature, proof verification, commitment binding, attestation storage with expiry.
- 23 Dec: router transaction 2. Quorum, route signature, nonce, expiry, policy, pause. Attack lab cases for every gate.
- 24 Dec: CCTP leg. Funded testnet accounts, testnet USDC, approve, burn, attestation fetch, mint on destination. Destination vault and share credit.
- 25 Dec: CLI demo command end to end, standalone verifier, event audit output.
- 26 Dec: hard deadline for the full cross-chain mint. If it cannot complete, fall back to a real burn plus recorded attestation and state exactly which leg was observed.
- 27 Dec: tests, CI, README with real IDs and hashes, honest status table.
- 28 Dec: fresh clone test following only the README. Fix every mismatch. Record the demo video if time allows, it is optional.
- 29 Dec: submit hours before 21:00 WAT. Verify the DoraHacks page, repo link, contract IDs and hashes from a clean session.

## Decision

Full scope chosen on 18 Dec 2026; build directed to start. Build everything, verify each piece, label mocks and simulated yield exactly as they are.
