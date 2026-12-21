# Emergency pause runbook (testnet)

1. Confirm the trigger: peg break, oracle disagreement, attestor compromise,
   or stuck CCTP message. Record tx hashes and times.
2. Simulate the change: `simulateGuardrails` in `ops/guardrails.mjs` with
   `{paused: true}`; review the diff.
3. Two-person approval (treasurer + attestor operator), or single-operator
   emergency override with a written note if funds are actively at risk.
4. Execute the admin pause transaction; never re-burn a stuck route.
5. Verify on-chain: route attempts must fail `Paused #9`
   (plain English in `errors.json`); record the failed tx hash.
6. Post-change confirmation: dashboard status, alert webhook fired, incident
   note with resume criteria. Unpause through the same simulate-diff-verify
   flow.
