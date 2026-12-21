// Guardrails change management (testnet): simulate -> diff -> two-person
// approval -> execute is an admin transaction (not run here) -> verify.
// This module produces the diff and checks the proposed values; it never
// submits. Emergency pause: set paused=true through the same flow with
// approver override documented in docs/PAUSE_RUNBOOK.md.
export function diffGuardrails(current, proposed) {
  const rows = [];
  for (const k of Object.keys(proposed)) {
    if (JSON.stringify(current[k]) !== JSON.stringify(proposed[k]))
      rows.push({ field: k, from: current[k] ?? null, to: proposed[k] });
  }
  return rows;
}
export function simulateGuardrails(current, proposed) {
  const problems = [];
  if (proposed.capUsdc != null && !(Number(proposed.capUsdc) > 0)) problems.push('cap must be positive');
  if (proposed.threshold != null && proposed.threshold < 2) problems.push('threshold below 2 removes threshold protection');
  if (proposed.pegBandBps != null && proposed.pegBandBps > 500) problems.push('peg band wider than 500bps is unsafe');
  return { ok: problems.length === 0, problems, diff: diffGuardrails(current, proposed),
    requires: 'two-person approval, then admin transaction, then on-chain verify read-back' };
}
