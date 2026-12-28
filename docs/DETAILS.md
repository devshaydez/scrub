# Scrub details

Detail moved out of the README so the front page stays short. Figures come from `deployments.json`.

## Environment variables

None of these are needed for the judge-path command in the README; every one is optional with a public-testnet default, or only used by deploy, demo, ops or EVM scripts. Names only are listed in [`.env.example`](../.env.example); never commit real values.

| Variable | Used for |
| --- | --- |
| `AMOUNT_STROOPS` | Demo CCTP route amount override |
| `ARBITRUM_SEPOLIA_RPC_URL` | Arbitrum Sepolia RPC for LayerZero delivery and gas bridging |
| `AXELAR_POLL_SECS` | Axelar approval polling timeout |
| `BASE_SEPOLIA_RPC_URL` | Base Sepolia RPC for vault, receivers and mint scripts |
| `DEPLOYER_PRIVATE_KEY` | Testnet EVM deployer key for vault and receiver scripts |
| `LZ_WAIT_SECS` | LayerZero delivery wait timeout |
| `PORT` | Local dashboard server port |
| `POSITION_SALT` | Vault position commitment salt for EVM credit scripts |
| `POSITION_SECRET` | Vault position commitment secret for EVM credit scripts |
| `POSITION_VERIFIER_ADDRESS` | Existing position verifier address for EVM deploy scripts |
| `RELAYER_ADDRESS` | CCTP relayer address for EVM deploy scripts |
| `RELAYER_PRIVATE_KEY` | Testnet relayer key for the CCTP mint script |
| `SCRUB_ALERT_WEBHOOK` | Webhook URL for ops alert checks |
| `SCRUB_ARB_RPC_URL` | Arbitrum Sepolia RPC override for CLI code-hash checks |
| `SCRUB_BASE_RPC_URL` | Base Sepolia RPC override for CLI vault and code-hash checks |
| `SCRUB_DEPLOYMENTS` | Path override for the deployments record the CLI reads |
| `SCRUB_HORIZON_URL` | Horizon endpoint override for the CLI |
| `SCRUB_RPC_URL` | Soroban RPC endpoint override for the CLI |
| `SCRUB_SIGNER_PORT` | Local signer service port |
| `SCRUB_SOURCE_ACCOUNT` | Source account override for CLI Stellar calls |
| `SCRUB_TREASURER_KEY` | Path to the treasurer ML-DSA-65 key file for the local signer service |
| `STELLAR_BIN` | Path to the stellar-cli binary |
| `STELLAR_CLI_VERSION` | stellar-cli version pinned in CI (workflow only) |
| `STELLAR_RPC_URL` | Soroban RPC endpoint override for deploy and demo scripts |
| `STELLAR_SECRET` | Testnet Stellar secret for deploy, demo and keepalive (CI secret; keepalive falls back to a friendbot-funded throwaway key) |
| `TARGET_CONTRACT` | Router contract override for the USDC funding script |
| `TRANSFER_USDC` | USDC amount to transfer in the funding script |
| `USDC_ADDRESS` | USDC token address override for EVM deploy scripts |
| `USDC_AMOUNT` | USDC amount wanted by the funding script |
| `VAULT_EVM_ADDRESS` | Destination vault override for the demo route |

## Fees and yield, headline route

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| CCTP fee (burned minus minted, from `deployments.json`) | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0x4D5205480996B93d2307Fa72BaC54048B1E9065e` (Circle forwarding relayer, from the mint transaction) |
| Vault liquid USDC, final read-back | 0 base units (all supplied) |
| Supplied to Aave, aToken balance | 940,000 base units at supply, 1.2480% APR; accrual read back at 2026-12-28T08:41:56.854Z (totalAssets 940001) |

1.00 USDC burned, 0.94 USDC minted: the 0.06 difference is Circle's CCTP forwarding fee, taken from the amount so no destination gas is needed; it is not a Scrub charge.

Withdrawal uses a Groth16 ownership proof and a nullifier: the position
commitment hides which depositor owns which position, amounts and hashes
stay public, and no cooldown is recorded in `deployments.json`. Route
lifecycle (requested, signed, burned, CCTP pending via Circle Iris, minted,
credited, supplied) is shown on the dashboard from the same record; resume
means re-checking Iris by burn tx, never re-burning.

## Audit-trail extras

Moved to [MESSAGING_RAILS.md](MESSAGING_RAILS.md). No tokens move over Axelar or LayerZero; CCTP settles the money.

## The five gates

A transfer moves only if all five pass, in two transactions. Each gate closes a hole the others leave open.

| Gate | What must be true | Hole it closes |
|---|---|---|
| 1. ZK reserves proof bound to a signed report | A Groth16 proof shows reserves cover liabilities for the exact report the attestors signed, tied together by a Poseidon commitment, without revealing balances. Report epochs must strictly increase (`EpochReplay` #24) and the signed minimum reserve ratio has an on-chain floor of 10000 bps (`ReserveRatioTooLow` #25) | A signed report alone asks you to trust the numbers. A proof alone could be for a different report than the one approved |
| 2. USDC/USD peg gate + NAV valuation quorum | Primary: USDC/USD from Reflector and RedStone must both be fresh and inside 0.99 to 1.01, guarding the asset that moves. NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report's valuation price within a deviation band, for funds whose reserves are BTC or other non-stablecoin assets | A depegged stablecoin, or a manipulated or stale reserve valuation, stops the route |
| 3. On-chain reserve check | The router reads the reserve account balance of the reserve token fixed at deploy (externally issued Circle USDC on Stellar testnet, not a token Scrub mints), prices it by the fresh USDC/USD peg readings, and blocks unless it covers the proved total cap at the signed minimum ratio (`ReserveShortfall` #34); reserves moved after attestation block the route, liabilities stay private. | Reserves cannot be drained after attestation and still back the route |
| 4. . ML-DSA-65 authorization | A 2-of-3 threshold of distinct active attestors signs the report and the treasurer signs the route (amount, destination, vault, nonce, expiry, rail); attestor signatures bind `min_ratio_bps` and the report epoch, both with post-quantum ML-DSA-65 verified natively by Soroban (CAP-87) | Proof and prices do not say who approved this exact transfer. Domain separation, nonce and expiry stop replay and parameter swaps |
| 5. . Policy and circuit breaker | Per-route cap, allowlisted destinations and vaults, a pause switch, a distinct error per failed check, and no instant or single-key withdraw: router USDC leaves through a gated route, or through timelocked recovery (admin proposes, 48-hour public delay, admin authorization plus treasurer ML-DSA-65 signature to execute, admin can cancel) | Even an approved route must stay inside treasury policy, and operators get one switch that stops everything |

The peg gate is the primary price check because USDC is the asset leaving the treasury: Reflector and RedStone must both read fresh and inside 0.99 to 1.01, failing closed with `PegBroken` #19, while Circle CCTP redeems at par. The BTC/USD quorum is the NAV valuation check for funds holding non-stablecoin reserves: at least 2 of 3 oracles must agree with the valuation price the attestors sign, and disagreement blocks the route. Chainlink has no USDC/USD testnet feed, so it sits in the NAV quorum only.

## Who can change what

Admin is a 2-of-2 Stellar multisig account (two keys, threshold 2). The guardian is a separate account whose only power is vetoing pending loosening changes. Loosening means anything that widens what can move or who can approve it; tightening is always instant.

| Change | Who | Delay | Veto |
|---|---|---|---|
| Pause, lower cap/fee, remove destination/vault, deactivate attestor, tighten oracle/peg limits (or restore up to deploy baseline) | Admin multisig | Instant | n/a |
| Treasurer rotation | Admin proposes with the new treasurer's proof-of-possession signature, admin executes | 48 hours | Guardian |
| Add attestor, rotate attestor key | Admin proposes, admin executes; adding an existing attestor_id is rejected (`AttestorExists` #31), never an overwrite | 48 hours | Guardian |
| Cap/fee raise above deploy baseline, new destination, new vault | Admin proposes, admin executes | 48 hours | Guardian |
| Widen oracle staleness/deviation or peg band beyond deploy baseline | Admin proposes, admin executes | 48 hours | Guardian |
| Admin rotation | Admin proposes, timelock executes into a pending admin, new admin calls `accept_admin` to take over (two-step, router/quorum/registry) | 48 hours | Guardian |
| Guardian rotation | Admin proposes, admin executes | 48 hours | Guardian |
| Recovery withdraw | Admin proposes, admin + treasurer signature executes | 48 hours | Admin cancel; treasurer can withhold signature |
| Route USDC | Treasurer signature plus every gate | No admin path | Any gate failure blocks |

Initial attestors, destination and vault are fixed in the contract constructors, so there is no instant setup window after deploy. Live proof: a proposed treasurer rotation was blocked early (`AdminChangeTooEarly` #29), vetoed by the guardian, and execution after the veto failed (`AdminChangeNotFound` #28); an instant cap raise above baseline is refused (`AdminChangeTimelocked` #30). Rows in [EVIDENCE.md](EVIDENCE.md).

## Claim to test

| Claim | Where it is proven |
|---|---|
| Reserves proof bound to signed report, epoch cannot replay, ratio floor 100% | Router tests `replay_same_attestation_after_expiry_and_older_epoch_rejected`, `reserve_ratio_below_floor_rejected_before_proof`; circuit property sweep (12 seeded valid, 12 over-liability rejected) |
| One signature is not enough; bad signatures trap | `threshold_not_met_with_single_signer`, `duplicate_signer_rejected`; live `scrub break-it` |
| Over-cap route refused | Policy-first route checks; live `scrub break-it`; matrix row "amount over policy cap" |
| Attestation total cap proved and enforced across split routes | Circuit test `max_total_amount above liabilities fails to prove`; router test `attestation_total_cap_blocks_split_routes`; matrix row "amount over attestation total cap" (`AttestationCapExceeded` #32) |
| New epoch revokes the old attestation | Router test `new_epoch_revokes_old_attestation`; matrix row "route on revoked old epoch" (`AttestationRevoked` #33) |
| Signatures bound to network and router | Router tests `report_signature_for_other_router_traps`, `report_signature_for_other_network_traps`, `route_signature_for_other_router_traps`; matrix row "report signature for other router" |
| Burn tx matches routeId before credit | Demo backend `burnMatchesRoute` check before credit, headline script guard, `scrub verify` burn-return check; mismatched pair refused in `scripts/test-demo-api.mjs` |
| Stolen admin cannot rotate treasurer and execute | Router test `admin_hole_attack_rotate_propose_wait_execute_fails_after_guardian_veto`; live matrix rows admin propose / too-early / guardian veto / execute-after-veto |
| Recovery cannot drain instantly or with one key | `recovery_too_early_then_executes_after_delay_with_treasurer_sig`, `recovery_wrong_treasurer_signature_traps_after_delay`, `property_recovery_never_executes_before_delay` (64 seeded cases); live matrix rows propose / too-early / cancel |
| Verify distinguishes network failure from failed checks, wasm hash included | CLI tests `fetchJson retries transient failures`, `fetchJson and wasm hash network failure is distinct NETWORK UNREACHABLE` (exit 2) |
| BTC ownership check shape (throwaway testnet key) | `node scripts/btc-ownership.mjs` signs a message, verifies the key, checks balance on mempool.space testnet |
