# Scrub CLI

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Command-line tool for Scrub, a proof-gated cross-chain treasury router on
Stellar Soroban (testnet). Four gates must all pass before a real Circle CCTP
transfer can move funds:

1. **ZK reserves proof bound to the signed report** — Groth16 proof that
   reserves cover liabilities, commitment-matched to the attestor report.
2. **2-of-3 oracle quorum on valuation price** — Reflector / RedStone / Chainlink.
3. **ML-DSA-65 attestor + treasurer authorization** — post-quantum signatures
   on the report and on the exact route.
4. **Policy / circuit breaker** — caps, expiry, pause.

Only then does CCTP burn on Stellar testnet (domain 27) and mint into the
destination EVM vault on Base Sepolia (domain 6). Single-gate approaches each
leave a hole: oracle-only checks a price but not reserves or authorization;
signature-only checks who approved but not backing or current price;
proof-only checks a reserves statement but not live valuation, the specific
route, or policy. The attack lab (`scrub attack`) is the evidence: each bad
route blocked by a named gate.

Plain Node ESM, no TypeScript, no build step. Node 20+ (developed on Node 24).

## Honest status labels

- **Real**: proven by a contract id or transaction hash in
  `../deployments.json` that you can open in an explorer or re-check with
  `scrub verify`.
- **Axelar and LayerZero**: real testnet sends recorded in deployments.json. Axelar GMP message executed on the Base Sepolia receiver; LayerZero message delivered to the Arbitrum Sepolia receiver (Base Sepolia has no receive library for Stellar EID 40600).
- **Yield**: ScrubVaultV2 supplies USDC to Aave v3 on Base Sepolia (real testnet yield, hashes in deployments.json). Simulated yield exists only in the v1 vault.
- **UNVERIFIED**: not deployed or not recorded yet. Commands that cannot
  submit or check on-chain say so plainly and exit non-zero. No hash, price,
  or result is ever invented.

## Install

```sh
cd cli
npm install
```

Dependencies: `@noble/post-quantum` (ML-DSA-65 keygen/sign/verify) and
`@stellar/stellar-sdk` (contract-id validation and ledger-entry XDR for the
verifier). Submission shells out to `stellar` (stellar-cli 30.1.0, expected at
`~/.local/bin/stellar`; override with `STELLAR_BIN`).

## Commands

```sh
# Test keys only. Written to cli/keys/<role>.json (gitignored, mode 0600).
# Prints the 1952-byte public key; secret key (4032 bytes) is never printed.
# Signatures are 3309 bytes.
node bin/scrub.js keygen --role attestor
node bin/scrub.js keygen --role treasurer

# Sign an attestor report (see examples/report.json) with ML-DSA-65.
# Submits via stellar-cli only if ../deployments.json has contracts.router;
# otherwise prints the signed payload, says UNVERIFIED, exits non-zero.
node bin/scrub.js attest --report examples/report.json

# Sign a treasurer route authorization. --amount is a decimal (scaled 1e7).
node bin/scrub.js route --amount 10.5 --dest base-sepolia \
  --vault 0x<evm-vault-address> --nonce 1 \
  [--expiry <unix-seconds>] [--attestation-id <64-hex>]

# 5-step demo: [1/5] attestation ... [5/5] vault deposit, RESULT line
# listing mocked components. Without a deployment every on-chain step says
# UNVERIFIED and the exit code is non-zero; the local ML-DSA-65 cryptography
# is real and labeled as local.
node bin/scrub.js demo

# Standalone verifier: checks router contract existence, route tx success
# (Soroban RPC https://soroban-testnet.stellar.org + Horizon
# https://horizon-testnet.stellar.org), and recorded CCTP legs, one line per
# check. Exits non-zero on any failure or unverified leg. With no deployment
# it exits non-zero saying unverified.
node bin/scrub.js verify --router C... --route <tx-hash-or-route-id>

# Attack lab: the 9 scenarios with expected outcomes. Prints recorded
# results from deployments.json when present; otherwise UNVERIFIED per
# scenario and exit non-zero.
node bin/scrub.js attack

npm test   # node --test suite
```

Environment variables: `SCRUB_DEPLOYMENTS` (path override),
`SCRUB_SOURCE_ACCOUNT` (stellar-cli source account identity, default
`scrub`), `STELLAR_BIN`, `SCRUB_RPC_URL`, `SCRUB_HORIZON_URL`.

## deployments.json

Written by the deployment side at `../deployments.json`; this CLI only reads
it. Expected shape:

```json
{
  "network": "testnet",
  "contracts": {
    "router": "C...",
    "attestorRegistry": "C...",
    "quorum": "C...",
    "mockRails": "C..."
  },
  "evmVault": "0x...",
  "txs": { "attest": "hash", "route": "hash", "cctpBurn": "hash", "cctpMint": "hash" },
  "attacks": [{ "name": "...", "expected": "...", "result": "pass|fail", "detail": "..." }]
}
```

Optional extension the CLI/dashboard understand if present:
`"cli": { "attestFunction": "...", "routeFunction": "...", "sourceAccount": "..." }`
and `"gates": { "zkProof": "real", "quorum": "real", "authorization": "real", "policy": "real" }`.

## Signed message byte layouts (contract side MUST match exactly)

The Soroban contracts must reconstruct these exact bytes and pass them to
`env.crypto().ml_dsa_65_verify(public_key, message, signature)`. All integers
are big-endian. No length prefixes, no padding except the vault field. Domain
separators are raw UTF-8 with no NUL terminator. ML-DSA-65 signing uses the
empty FIPS 204 context string (see ambiguities below).

### REPORT (attestor signs) — 76 bytes

| Offset | Length | Field |
| --- | --- | --- |
| 0 | 16 | `"ROUTER:REPORT:V1"` UTF-8 |
| 16 | 8 | `epoch` u64 BE |
| 24 | 16 | `valuation_price` i128 BE, scaled 1e7 (e.g. USDC/USD 1.0000000 = 10000000) |
| 40 | 32 | `commitment` (Poseidon commitment from the reserves circuit) |
| 72 | 4 | `attestor_id` u32 BE |

Golden example (epoch 1, valuation 1.0000000, commitment `00…01`, attestor 7),
asserted in `test/messages.test.js`:

```
524f555445523a5245504f52543a5631 0000000000000001
00000000000000000000000000989680
0000000000000000000000000000000000000000000000000000000000000001
00000007
```

### ROUTE (treasurer signs) — 115 bytes

| Offset | Length | Field |
| --- | --- | --- |
| 0 | 15 | `"ROUTER:ROUTE:V1"` UTF-8 |
| 15 | 16 | `amount` i128 BE, scaled 1e7 |
| 31 | 4 | `dest_domain` u32 BE (CCTP domain; Base Sepolia = 6, Stellar = 27) |
| 35 | 32 | `vault` EVM address (20 bytes) left-padded with 12 zero bytes, as CCTP encodes `mintRecipient` |
| 67 | 8 | `nonce` u64 BE |
| 75 | 8 | `expiry` u64 BE, Unix seconds |
| 83 | 32 | `attestation_id` (id of the stored attestation this route relies on) |

Golden example (amount 10.5000000, domain 6, vault `0x1111…1111`, nonce 42,
expiry 1893456000, attestation `abab…ab`), asserted in `test/messages.test.js`:

```
524f555445523a524f5554453a5631 00000000000000000000000006422c40
00000006
0000000000000000000000001111111111111111111111111111111111111111
000000000000002a 0000000070dbd880
abababababababababababababababababababababababababababababababab
```

### Scaling note

Valuation price and amount are scaled 1e7 to match Stellar's 7-decimal USDC
SAC. CCTP messages use 6 decimals; converting at burn time is the router
contract's job, and the signed amount stays in 1e7 units.

## Assumed contract invocation interface

Until the router contract ABI is final, `attest`/`route` submit with
stellar-cli using these defaults (overridable via `deployments.json` `cli`
fields above). Byte arrays are passed as lowercase hex without `0x`:

```sh
stellar contract invoke --id <router> --source-account scrub --network testnet -- \
  attest --epoch <u64> --valuation_price <i128> --commitment <64-hex> \
         --attestor_id <u32> --signature <6618-hex>

stellar contract invoke --id <router> --source-account scrub --network testnet -- \
  route --amount <i128> --dest_domain <u32> --vault <64-hex-padded> \
        --nonce <u64> --expiry <u64> --attestation_id <64-hex> \
        --signature <6618-hex>
```

If invocation fails, the exact stellar-cli error is printed and the command
exits non-zero; nothing is reported as submitted without a zero exit.

## Attack lab expectations

| # | Scenario | Expected |
| --- | --- | --- |
| 1 | Reserves below liabilities | `E_BAD_PROOF` (or proof generation failure) |
| 2 | Proof for a different report | `E_COMMITMENT_MISMATCH` |
| 3 | Only one oracle agrees | `E_QUORUM_FAILED` |
| 4 | Stale oracle plus outlier oracle | `E_STALE_ORACLE` / `E_QUORUM_FAILED` |
| 5 | Flipped bit in treasurer signature | Host trap (ML-DSA-65 verify panics; NOT an error code) |
| 6 | Replayed route nonce | `E_NONCE_USED` |
| 7 | Expired route authorization | `E_EXPIRED` |
| 8 | Amount over policy cap | `E_POLICY_LIMIT` |
| 9 | Route while router is paused | `E_PAUSED` |

Live attack execution needs the final contract ABI, funded test accounts, and
proof fixtures from the contract side. Until those exist and results are
recorded in `deployments.json`, `scrub attack` prints the table with
UNVERIFIED status and exits non-zero rather than faking outcomes.

## Open ambiguities for the coordinator

1. **ML-DSA-65 context string.** This CLI signs with the empty FIPS 204
   context (`@noble/post-quantum` default). Assumed the Soroban host
   `ml_dsa_65_verify` also verifies with empty context. Must be confirmed
   against a deployed verifier contract before demo day; if the host expects
   a context, both sides change together.
2. **Router ABI.** Function names (`attest`, `route`), argument names, and
   hex encoding of `BytesN` arguments in stellar-cli are assumptions,
   overridable in `deployments.json`. The signed message layouts above are
   the fixed part; the invocation wrapper is not.
3. **`attestation_id` derivation.** The CLI treats it as an opaque 32-byte
   value supplied by the caller (`--attestation-id`), defaulting to zeros
   with a printed warning. How the router derives it from a stored
   attestation (hash of report fields? sequential id padded?) must be
   defined contract-side and fed back to the CLI.
4. **Amount scaling at the CCTP boundary.** Signed amount is 1e7-scaled;
   CCTP burn amount is 6-decimal. Who rounds/truncates, and is a sub-1e-6
   remainder rejected or dropped? Contract-side decision.
5. **Valuation asset.** The report carries one valuation price; which asset
   pair (e.g. USDC/USD vs XLM/USD) the quorum compares against must match
   what Reflector/RedStone/Chainlink feeds the quorum contract reads.
