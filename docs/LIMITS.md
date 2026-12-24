# Scrub limits

## Scope: what is real and what is not claimed

**Real, proven by the transactions above:**
the ZK reserves proof, the 2-of-3 attestor threshold, the 2-of-3 valuation quorum, the USDC/USD peg gate, ML-DSA-65 authorization, policy limits and circuit breaker, the CCTP burn and direct mint into the vault, share accounting, commitment positions with nullifier withdrawal, Aave v3 supply with interest accruing (read-back above). Axelar and LayerZero messaging are audit-trail extras, proven in [docs/DETAILS.md](MESSAGING_RAILS.md), not settlement.

Notes that are facts, not caveats on the above: Aave yield comes from its legacy Base Sepolia market because that is the market listing Circle USDC; its current market lists a faucet token and cannot take CCTP-minted USDC. LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. DIA reader code exists but is never called by `read_quorum` and its configured testnet instance is archived/gone; Pyth is a stub that always errors (no client, paid subscription required); Band has no contract code at all. None is in the live quorum ([details](../STATUS.md)). The live quorum is exactly Reflector, RedStone and Chainlink for valuation, plus Reflector and RedStone for the peg gate. An unavailable oracle counts as no reading, never as agreement.

**Not claimed:**
- Quantum-private. ML-DSA-65 gives post-quantum authentication, but Groth16 on BN254 is not post-quantum, so balance privacy would not survive a large quantum computer.
- Private yield. Positions are commitment-based, but amounts and hashes are public.
- That balances are true on any chain. The proof shows the attestors' stated balances cover liabilities, which is why attestors are registered, threshold-sign the report, and one compromised attestor cannot move funds alone.
- Mainnet readiness, an audit, or a production trusted setup. The setup ceremony is hackathon-grade, disclosed with a production multi-party ceremony plan in [circuits/README.md](../circuits/README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).

Known limits, stated plainly:

- DIA, Pyth and Band reader code exists in the source but is not called by the live quorum; DIA is never called by `read_quorum` and its testnet instance is archived/gone, Pyth is a stub that always errors, and Band has no contract code at all.
 distinct attestors are admin-registered with a possession proof at registration, so distinctness is still an admin-trust assumption (one operator could hold multiple IDs); quorum limit changes are bounded on-chain and emit events, and admin transfer is two-step, but the admin remains a trusted operator; contracts self-extend TTL on use, but an idle contract still needs a keepalive before its TTL lapses; Groth16 G1 and IC points are checked on-chain, while G2 on-curve/subgroup validation is whatever the Soroban pairing host function enforces (soroban-sdk 30 exposes no G2 check), stated in the code; the trusted setup had three phase-2 contributions by non-independent contributors (same operator/machine, `CEREMONY_TRANSCRIPT.md`), not a production ceremony; mock-rails and spike contracts remain in the repo for tests but are not deployed and not wired into the router (non-CCTP rails revert `RailNotAllowed` #22). The run-your-own path is `make deploy-testnet` (fresh Stellar + EVM deploy, rewrites `deployments.json`), fund the router, then `scripts/fresh-headline-route.mjs`; `make demo` runs setup/quorum/attest and the CCTP route is `scripts/demo.mjs route-cctp`.

Everything runs on free resources: friendbot XLM, testnet USDC bought on SDEX, free oracle reads and testnet ETH.

Evidence site: every figure comes from deployments.json, the on-chain record of the headline route, and the Verify screen re-reads public Stellar and Base RPCs live from your browser. The workflow preview lets you change the amount, vault, expiry or inject a failure and watch the four gates respond, built from the attack-lab cases. Transfers themselves run from the CLI.
