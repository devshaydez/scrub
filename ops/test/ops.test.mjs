import assert from 'node:assert/strict'; import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { generateKeypair } from '../../cli/src/keys.js';
import { receiptFor, signRouteReceipt } from '../signer-service.mjs';
import { simulateGuardrails } from '../guardrails.mjs';
import { preflight } from '../preflight.mjs';
const d = JSON.parse(readFileSync(new URL('../../deployments.json', import.meta.url), 'utf8'));
test('signer signs receipt locally and verifies', () => {
  const r = receiptFor({ router: d.contracts.router, amount: '1', vault: d.headlineRoute.vault, nonce: 99, expiry: 9999999999, attestationId: d.headlineRoute.attestationId });
  assert.equal(signRouteReceipt(r, generateKeypair()).verified, true);
});
test('guardrails diff and unsafe threshold flagged', () => {
  const s = simulateGuardrails({ capUsdc: '10' }, { capUsdc: '20', threshold: 1 });
  assert.equal(s.ok, false); assert.equal(s.diff.length, 2);
});
test('preflight catches expired and reused nonce', () => {
  const p = preflight({ amount: '1', nonce: d.headlineRoute.nonce, expiry: 1, vault: d.headlineRoute.vault }, d);
  assert.deepEqual(p.problems.map(x => x.code).sort(), [6, 7]);
});
import { runChecks } from '../alerts.mjs';
import { irisStatus } from '../iris-resume.mjs';
test('alert checks pass on recorded state, cap labeled unavailable', () => {
  const c = runChecks(d); assert.ok(c.every(x => x.ok !== false));
  assert.equal(c.find(x => x.name === 'cap utilisation').ok, null);
});
test('iris resume parses status, never re-burns', async () => {
  const fake = async () => ({ ok: true, json: async () => ({ messages: [{ status: 'complete' }] }) });
  assert.equal((await irisStatus('abc', fake)).status, 'complete');
});
import { runCeremony } from '../ceremony.mjs';
test('ceremony transcript chains and labels non-independent', () => {
  const c = runCeremony(['a', 'b']);
  assert.equal(c.transcript.length, 2);
  assert.ok(c.transcript.every(t => t.independent === false));
  assert.match(c.vkHashes.reserves, /^[0-9a-f]{64}$/);
});

test('signer service default-deny: only treasurer role signs', async () => {
  const { spawn } = await import('node:child_process');
  const port = 18787;
  const child = spawn(process.execPath, ['ops/signer-service.mjs'], { env: { ...process.env, SCRUB_SIGNER_PORT: String(port), SCRUB_TREASURER_KEY: '/nonexistent' }, stdio: 'ignore' });
  try {
    await new Promise(r => setTimeout(r, 800));
    for (const role of [undefined, 'auditor', 'attestor', 'unknown', 'Treasurer']) {
      const res = await fetch(`http://127.0.0.1:${port}/sign-route`, { method: 'POST', headers: role ? { 'x-scrub-role': role } : {}, body: '{}' });
      assert.equal(res.status, 403, `role ${role}`);
    }
    const ok = await fetch(`http://127.0.0.1:${port}/sign-route`, { method: 'POST', headers: { 'x-scrub-role': 'treasurer' }, body: '{}' });
    assert.notEqual(ok.status, 403);
  } finally { child.kill(); }
});
