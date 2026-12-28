# Mainnet readiness checklist

Scrub is proven on Stellar and Base Sepolia testnets, with a recorded
mainnet oracle read (2026-12-26) and a live mainnet ledger check on the
evidence site. Scrub is not deployed on mainnet. Nothing below is
claimed done until its box is checked with evidence.

## Gates before any mainnet value moves

- [ ] Independent external audit of router, quorum, registry and vault,
      using [AUDIT_PACKET.md](AUDIT_PACKET.md) as the handover.
- [ ] Independent multi-party phase-2 ceremony for both circuits, with
      published transcript and pinned verification keys replacing the
      current three non-independent contributions.
- [ ] Real attestor organisations registered with possession proofs;
      no single operator holding multiple attestor IDs.
- [ ] Admin 2-of-2 multisig keys held by separate people, guardian held
      separately again; KMS or HSM signing for treasurer and attestors.
- [ ] Reserve account holding the production reserve asset, with the
      reserve check priced by mainnet oracle readings; ownership and
      encumbrance still rest on attestor and custodian evidence.
- [ ] Mainnet oracle quorum confirmed live (Reflector, RedStone,
      Chainlink) with staleness and deviation bounds reviewed.
- [ ] Circle CCTP mainnet route rehearsed at small size, fee and
      forwarding behaviour recorded, destination vault audited.
- [ ] TTL keepalive, pause runbook ([PAUSE_RUNBOOK.md](PAUSE_RUNBOOK.md)),
      alerting and incident contacts staffed.
- [ ] Pilot agreement signed with one issuer or fund treasury, success
      metrics agreed (see [MARKET.md](MARKET.md)).
- [ ] Legal review of custody, securities and money-transmission
      posture for the pilot jurisdiction.

## Already in place on testnet

- Five gates enforced in the route transaction, 21 bad routes blocked
  live, 52-row evidence matrix with transaction hashes.
- Timelocked loosening changes with guardian veto, timelocked recovery,
  no instant or single-key drain.
- One-command public verification and an offline recorded-evidence
  check (`node scripts/judge.mjs`).
