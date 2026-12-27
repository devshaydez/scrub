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

# Attack lab: prints the 14 recorded bad routes from deployments.json
# (13 from make attack plus duplicate attestor signer); without a
# deployment, 9 base scenarios UNVERIFIED and exit non-zero.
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
    "axelarAdapter": "C...", "layerzeroAdapter": "C..."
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
empty FIPS 204 context string (confirmed against the deployed contracts; see resolved ambiguities below).

### REPORT (attestor signs) — 183 bytes, bound to network and router

| Offset | Length | Field |
| --- | --- | --- |
| 0 | 15 | `"SCRUB:REPORT:V2"` UTF-8 |
| 15 | 32 | `network_id` (SHA-256 of the Stellar network passphrase) |
| 47 | 56 | `router` contract strkey UTF-8 |
| 103 | 8 | `epoch` u64 BE |
| 111 | 16 | `valuation_price` i128 BE, scaled 1e7 |
| 127 | 32 | `commitment` (Poseidon commitment from the reserves circuit) |
| 159 | 4 | `attestor_id` u32 BE |
| 163 | 4 | `min_ratio_bps` u32 BE (bound into the signature) |
| 167 | 16 | `max_total_amount` i128 BE (proved attestation total cap, stroops) |

Golden example asserted in `test/messages.test.js` (router
`CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK`, epoch 1,
valuation 1.0000000, commitment `00…01`, attestor 7, cap 100000000):

```
53435255423a5245504f52543a5632cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd4724343564f5041345a5137473754495457525951513442344747553546345a41505633425a32564347413349565a434f554e3337415348524b00000000000000010000000000000000000000000098968000000000000000000000000000000000000000000000000000000000000000010000000700003a9800000000000000000000000005f5e100
```

### ROUTE (treasurer signs) — 206 bytes, bound to network and router

| Offset | Length | Field |
| --- | --- | --- |
| 0 | 14 | `"SCRUB:ROUTE:V2"` UTF-8 |
| 14 | 32 | `network_id` (SHA-256 of the Stellar network passphrase) |
| 46 | 56 | `router` contract strkey UTF-8 |
| 102 | 16 | `amount` i128 BE, scaled 1e7 |
| 118 | 4 | `dest_domain` u32 BE (CCTP domain; Base Sepolia = 6, Stellar = 27) |
| 122 | 32 | `vault` EVM address left-padded with 12 zero bytes |
| 154 | 8 | `nonce` u64 BE |
| 162 | 8 | `expiry` u64 BE, Unix seconds |
| 170 | 32 | `attestation_id` |
| 202 | 4 | `rail` u32 BE (only 0 = CCTP settles) |

Golden example asserted in `test/messages.test.js`:

```
53435255423a524f5554453a5632cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd4724343564f5041345a5137473754495457525951513442344747553546345a41505633425a32564347413349565a434f554e3337415348524b00000000000000000000000006422c40000000060000000000000000000000001111111111111111111111111111111111111111000000000000002a0000000070dbd880abababababababababababababababababababababababababababababababab00000000
```

### Scaling note

Valuation price and amount are scaled 1e7 to match Stellar's 7-decimal USDC
SAC. CCTP messages use 6 decimals; converting at burn time is the router
contract's job, and the signed amount stays in 1e7 units.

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

Live attack execution runs against the deployed testnet router
(`scripts/attack.mjs`, recorded in `deployments.json`); `scrub attack`
prints the recorded table. Without a deployment it prints UNVERIFIED and
exits non-zero rather than faking outcomes.

## Resolved ambiguities (kept for record)

All five are settled against the deployed contracts, which are
authoritative (`contracts/common/src/lib.rs` for message layouts): empty
FIPS 204 context confirmed by live attest/route; router ABI is the
deployed `attest`/`route` (the CLI's own attest/route commands are legacy
and refuse, the proven path is `scripts/demo.mjs`); `attestation_id` is
derived contract-side from the stored report; route amounts are
1e7-scaled stroops and the CCTP burn converts to 6 decimals in the
router; the valuation price is BTC/USD 1e7-scaled, compared against the
Reflector/RedStone/Chainlink quorum. Original questions:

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
