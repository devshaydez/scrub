# Scrub EVM Vault (Base Sepolia)

> Current deployment is ScrubVaultV2 (`0xedd802E560AbCe0E98E4E35E30d2d3a607Ea2d3A`), which supplies USDC to Aave v3 on Base Sepolia for real testnet yield and disables simulated yield. This document describes the v1 vault that V2 inherits from; where it says simulated yield, that is v1 behavior, superseded in V2. EVM tests: 26 passing (15 v1, 10 v2, 1 real-verifier).

Destination vault for Scrub routes. The Stellar-side router gates a
transfer (ZK reserves proof + oracle quorum + ML-DSA-65 authorization), then
burns USDC via Circle CCTP. The mint lands in this vault on Base Sepolia,
the vault records a commitment-based position, simulated yield accrues to
the share price, and the position holder withdraws by presenting a Groth16
proof of commitment ownership.

**Yield in this v1 vault is simulated.** There is no yield strategy behind it (ScrubVaultV2 replaces this with a real Aave v3 supply).
Simulated yield is operator-funded USDC transferred in via
`accrueSimulatedYield()`, which raises the share price. It must be labelled
simulated everywhere it is presented (UI, submission copy, demo).

**Status: not deployed.** Nothing in this directory has been deployed to
Base Sepolia yet, and no Base Sepolia transaction has been sent. Everything
below is verified only by local tests against a local EVM (ganache) with a
MOCKED position verifier. See "What is unverified" at the end.

## Base Sepolia / CCTP reference

| Item | Value |
| --- | --- |
| Chain | Base Sepolia (chainId 84532), public RPC `https://sepolia.base.org` |
| CCTP domain (Base Sepolia) | 6 |
| CCTP domain (Stellar testnet) | 27 |
| USDC (Base Sepolia) | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| TokenMessengerV2 (Base Sepolia) | `0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA` |
| MessageTransmitterV2 (Base Sepolia) | `0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275` |
| Circle attestation API (sandbox) | `https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=<stellar-burn-tx-hash>` |

## How a route lands in the vault

1. **Burn (Stellar side, coordinator's piece).** The router burns USDC via
   CCTP on Stellar testnet with `mintRecipient` set to this vault's address
   encoded as bytes32 (left-padded: `0x000000000000000000000000<vault
   address without 0x>`). The deploy script prints this value.
2. **Attestation.** Circle's attestation service signs the burn message
   after Stellar finality. `scripts/cctp-mint.mjs --tx <stellar-burn-hash>`
   polls the sandbox API above until the attestation status is `complete`.
3. **Mint (anyone can relay).** The script calls
   `receiveMessage(message, attestation)` on MessageTransmitterV2, which
   mints USDC to the burn's `mintRecipient` — this vault — regardless of who
   relays. The relaying key only pays gas, so it needs Base Sepolia faucet
   ETH (`RELAYER_PRIVATE_KEY` in env). The script prints the mint tx hash.
4. **Credit (relayer).** The relayer observes the mint and calls
   `creditRoute(routeId, amount, commitment)` where `amount` is the amount
   actually minted (CCTP fees, if any, are deducted before mint, so credit
   the minted amount, not the burned amount). The vault checks its USDC
   balance covers `accountedAssets + amount` (proving the mint landed),
   records `commitment -> {principal, shares, active}`, and mints the
   position's shares to the vault itself — not to a named depositor.
5. **Simulated yield.** The owner/relayer funds simulated yield with
   `accrueSimulatedYield(amount)` (approve USDC first). No new shares are
   minted, so the share price rises for every position.
6. **Withdraw.** The holder presents a Groth16 proof to
   `withdrawWithProof(a, b, c, publicSignals, recipient)`. The vault
   verifies the proof, checks the nullifier is unused, burns the position's
   shares, and pays their current asset value (principal plus simulated
   yield accrued while held) to `recipient`.

### Why credit is a separate step, and its trust assumption

CCTP delivers bare USDC to `mintRecipient`. The mint carries no Scrub
metadata the vault can read on-chain: no commitment, no routeId, and the
vault cannot itself verify which Stellar burn a given mint came from. So
recording the position has to be a separate step after the mint lands, and
someone has to tell the vault which commitment the minted USDC belongs to.
That someone is the relayer.

Honest trust assumption: **the relayer is trusted to credit the right
commitment and amount for a mint it observed.** The contract limits the
damage a faulty or malicious relayer can do — it can only credit against
USDC actually sitting in the vault above accounted assets, each `routeId`
credits at most once (retries revert), each commitment can be recorded at
most once ever, and only the relayer role can credit — but within those
bounds the relayer could attribute a landed mint to a commitment of its
choosing. Removing this assumption would need the vault to verify the CCTP
message/attestation itself (or a proof binding the burn to the commitment),
which is out of scope for this hackathon build and should be stated as a
limitation, not papered over.

A consequence of the accounting: USDC that has minted but not yet been
credited sits in the vault balance above `accountedAssets` and does not
affect the share price until credited. Unsolicited USDC transfers to the
vault likewise never affect the share price (and cannot be swept out; they
are stuck, which is deliberate — a sweep function could also drain a
pending route mint).

## Positions: what is hidden, what is visible

Positions are commitment-based. The vault stores
`commitment -> {principal, shares, active}` and holds the shares itself; no
depositor address is recorded for a routed position. What is hidden is
which depositor owns which position. Everything else is on-chain and
visible:

| Hidden | Visible |
| --- | --- |
| Which depositor owns which position (no depositor address is stored for a routed position; the link between a person and a commitment is not on-chain) | Total assets (`totalAssets()`) and total shares (`totalShares()`) |
| The secret behind a commitment (only the commitment hash is recorded) | Share price (`sharePrice()`) and every simulated-yield accrual amount and funder |
| Which withdrawal corresponds to which original depositor identity, beyond what timing/amount correlation reveals | Each position's commitment, principal amount, share amount, and active/withdrawn status |
|  | Every route credit: routeId, commitment, amount, shares minted, tx hash |
|  | Every withdrawal: commitment, nullifier, recipient address, shares burned, amount paid, tx hash |
|  | The CCTP burn and mint transactions, amounts, and the vault as mintRecipient |
|  | Plain deposits (`depositPlain`) in full: depositor address and amount |

Note the correlation caveat: amounts and timing are visible, so an observer
watching a specific burn amount and a matching credit/withdrawal amount can
make educated guesses. The commitment scheme hides the ownership link; it
does not hide amounts.

## Contract: `contracts/ScrubVault.sol`

Solidity `^0.8.24`, own ERC20-like share accounting (no OpenZeppelin
dependency). Shares are 6 decimals, matching USDC.

- `totalAssets()` — accounted assets: credited route principal + plain
  deposits + funded simulated yield − withdrawals. Backed by the vault's
  USDC balance (invariant: balance ≥ totalAssets). Uncredited mints and
  unsolicited transfers above this figure do not count.
- `totalShares()`, `balanceOf`, `allowance`, `transfer`, `approve`,
  `transferFrom` — share token surface. Routed-position shares sit in the
  vault's own balance; plain-deposit shares sit with the depositor.
- `sharePrice()` — assets per share scaled by 1e18; starts at 1e18 (1:1).
- `convertToShares(assets)` / `convertToAssets(shares)` — price conversions.
- **First-deposit inflation protection:** virtual shares/assets offset
  (`VIRTUAL_SHARES = VIRTUAL_ASSETS = 1e6`, i.e. 1 USDC / 1 share worth) in
  every conversion, so the first deposit prices 1:1 and a donate-and-dilute
  attack is absorbed by the virtual position instead of rounding a later
  depositor to zero shares. Combined with accounted-assets pricing (direct
  USDC donations do not move the price at all), and deposits that would mint
  zero shares revert. Covered by a test.
- `creditRoute(routeId, amount, commitment)` — relayer only, idempotent per
  `routeId` (second call reverts), commitment must be a BN254 field element
  and never reused, mint must have landed (balance check). Emits
  `PositionRecorded` and `RouteCredited`.
- `depositPlain(amount)` — direct USDC deposit via `transferFrom`, shares to
  the caller. Plain and fully visible; for local tests and seeding.
  `redeemPlain(shares, recipient)` is the matching exit for plain holders;
  it can only burn the caller's own shares, never routed-position shares.
- `withdrawWithProof(a, b, c, publicSignals, recipient)` — verifies the
  Groth16 proof via `IPositionVerifier`, enforces the public-signal checks
  below, marks the nullifier used, deactivates the position, burns its
  shares, pays `convertToAssets(shares)` to `recipient`. Emits
  `NullifierUsed` and `Withdrawn`.
- `accrueSimulatedYield(amount)` — owner or relayer only; pulls USDC in via
  `transferFrom`, mints no shares, emits `SimulatedYieldAccrued`.
  `totalSimulatedYieldAccrued` tracks the cumulative simulated amount.
  Allowed while paused (operator funding during an incident); deposits and
  withdrawals are not.
- `pause()` / `unpause()` — owner-only circuit breaker. Pause blocks
  `creditRoute`, `depositPlain`, `redeemPlain`, `withdrawWithProof`. Emits
  `Paused` / `Unpaused`.
- `setRelayer`, `setVerifier`, `transferOwnership` — owner-only admin, each
  emitting an event.
- Reentrancy guard on all asset-moving entry points; checks-effects-
  interactions ordering on withdrawal.

### Public signals: assumed order and amount semantics (confirm with circuits)

Assumption, to confirm with the circuits piece:

```
publicSignals = [commitment, nullifier, amount, recipientField]
```

- `commitment` — must match a recorded, active position.
- `nullifier` — BN254 field element, usable once ever.
- `amount` — the position **principal** in USDC base units: the amount the
  depositor committed to on the Stellar side, before the vault share price
  at credit time was known. The vault checks it equals the recorded
  principal. The payout is the position shares' current asset value
  (principal + simulated yield), not `amount`, so yield is paid out and a
  price move between proof generation and submission cannot strand a valid
  proof. If the circuit instead defines `amount` as the payout, the single
  `AmountMismatch` check in `withdrawWithProof` is the line to change.
- `recipientField` — `uint256(uint160(recipient))`, binding the proof to
  the payout address so a proof cannot be front-run to a different
  recipient.

### Verifier integration point

`contracts/IPositionVerifier.sol` declares
`verifyProof(uint[2], uint[2][2], uint[2], uint[4]) returns (bool)`. The
fixed-size `uint[4]` is deliberate: it matches the function selector of the
verifier snarkjs generates for a 4-public-signal circuit, whereas `uint[]`
would not. The real verifier is generated by snarkjs from the position
circuit (circuits piece) and deployed separately; the vault is pointed at it
with `setVerifier(address)`. The vault can be deployed before that with
verifier `address(0)`, in which case `withdrawWithProof` reverts with
`VerifierNotSet` and no position can exit until the real verifier is set —
sequence the demo accordingly.

`contracts/MockPositionVerifier.sol` is **MOCKED, for local tests only**: it
checks no proof and returns a configurable boolean. Never deploy it as the
vault's verifier on Base Sepolia; with it in place anyone could withdraw
any position. `contracts/MockUSDC.sol` is likewise a MOCKED 6-decimal token
with an unrestricted mint, for local tests only.

## Tooling

Plain npm, no Hardhat. `solc` (solc-js) compiles, `ethers` v6 + `ganache`
run local tests.

```sh
cd evm
npm install
npm run compile   # contracts/*.sol -> build/<Contract>.json
npm test          # node --test against local ganache
```

Keys come from environment variables only — never hardcode or commit them
(see `.env.example`; `.env` is gitignored). Testnet keys only.

### Deploy to Base Sepolia

Requires a deployer key with Base Sepolia faucet ETH:

```sh
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org \
DEPLOYER_PRIVATE_KEY=<testnet-key> \
npm run deploy:base-sepolia
```

Optional env: `RELAYER_ADDRESS` (defaults to deployer, with a warning),
`POSITION_VERIFIER_ADDRESS` (real snarkjs verifier; if unset, deploys with
verifier `address(0)` and withdrawals disabled until `setVerifier` — the
script never deploys the MOCKED verifier), `USDC_ADDRESS` (defaults to Base
Sepolia USDC above). The script refuses to run without the required env,
refuses a non-Base-Sepolia chainId, refuses a zero-balance deployer, and
prints the vault address, deploy tx hash, and the CCTP `mintRecipient`
bytes32 to use on the Stellar burn.

### Relay a CCTP mint

After the Stellar-side burn (testnet USDC on Stellar and the burn itself are
the coordinator's piece):

```sh
# Attestation status only, no key needed:
node scripts/cctp-mint.mjs --tx <stellar-burn-tx-hash> --check-only

# Relay the mint (key needs Base Sepolia faucet ETH for gas):
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org \
RELAYER_PRIVATE_KEY=<testnet-key> \
node scripts/cctp-mint.mjs --tx <stellar-burn-tx-hash>
```

Polls Circle's sandbox attestation API every 10s (configurable with
`--poll-seconds`, `--timeout-seconds`, default timeout 1800s), printing the
attestation status while pending, then calls `receiveMessage` on
MessageTransmitterV2 and prints the mint tx hash. Safe to re-run; if the
mint was already relayed, `receiveMessage` reverts on the used nonce and
the script says so. After the mint, the relayer calls `creditRoute()`.

## Tests

`npm test` — 26 tests, all passing locally at last run (ganache, MOCKED
verifier and MOCKED USDC):

- compile succeeds, deployable bytecode for vault and mocks
- first plain deposit prices 1:1 (share price 1e18)
- `creditRoute` records the commitment position, shares minted to the vault
- `creditRoute` idempotency: same routeId reverts; commitment reuse reverts
- non-relayer `creditRoute` reverts (including the owner)
- `creditRoute` before the mint lands reverts
- simulated yield raises share price to the exact expected value, is tracked
  in `totalSimulatedYieldAccrued`, emits `SimulatedYieldAccrued`
- `accrueSimulatedYield` by a non-owner/non-relayer reverts
- `withdrawWithProof` (MOCKED verifier) burns shares, pays principal +
  simulated yield, deactivates position, marks nullifier used
- nullifier reuse reverts
- invalid proof (mock returns false) reverts and leaves nullifier unused
- recipient and amount signal mismatches revert
- `withdrawWithProof` with no verifier set reverts
- pause blocks credit/withdraw/deposit; non-owner cannot unpause; unpause
  restores withdrawal
- first-deposit inflation attack: 1 micro-USDC first deposit + 10,000 USDC
  donation does not dilute the next depositor, who redeems in full

Note: the suite takes ~90s, mostly ganache transaction latency in this
environment (uWS fallback warning); that is tooling speed, not contract
behaviour. Revert assertions use `staticCall` because ganache does not
return revert data on `estimateGas`.

## Files

```
contracts/ScrubVault.sol       the vault
contracts/IPositionVerifier.sol    snarkjs verifier interface (integration point)
contracts/MockUSDC.sol             MOCKED, local tests only
contracts/MockPositionVerifier.sol MOCKED, local tests only
scripts/compile.mjs                solc-js compile -> build/
scripts/deploy-base-sepolia.mjs    env-only deploy, refuses without env
scripts/cctp-mint.mjs              Circle attestation poll + receiveMessage relay
test/vault.test.mjs                ganache tests (node --test)
.env.example                       env template, no real keys
```

## What is unverified until deployed

- **No deployment exists.** No vault address, no deploy tx hash, nothing on
  Base Sepolia. Any claim of a live vault needs the deploy tx hash from
  `deploy:base-sepolia`.
- **The real position verifier does not exist yet** (circuits piece). All
  withdrawal tests use the MOCKED verifier, so proof verification itself,
  the public-signal order, and the amount semantics are assumptions to
  confirm against the real circuit, then re-test end to end with a real
  proof before claiming withdrawals work.
- **No real CCTP transfer has been relayed.** `cctp-mint.mjs` was checked
  against Circle's sandbox API with a dummy hash (correctly polls
  `not_found` and times out cleanly) and refuses to run without env, but
  `receiveMessage` has not been executed against a real Stellar burn, and
  the minted-amount/fee behaviour on this route is unobserved.
- **Relayer operations are unbuilt**: watching for mints and calling
  `creditRoute` is currently a manual step. The trust assumption above
  applies to whoever operates it.
- Gas costs, Base Sepolia USDC behaviour (e.g. any transfer restrictions),
  and attestation latency on the Stellar route are unmeasured.
