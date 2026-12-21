import assert from 'node:assert/strict'; import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { generateKeypair } from '../../cli/src/keys.js';
import { receiptFor, signRouteReceipt } from '../signer-service.mjs';
import { simulateGuardrails } from '../guardrails.mjs';
import { preflight } from '../preflight.mjs';
const d = JSON.parse(readFileSync(new URL('../../deployments.json', import.meta.url), 'utf8'));
test('signer signs receipt locally and verifies', () => {
  const r = receiptFor({ amount: '1', vault: d.headlineRoute.vault, nonce: 99, expiry: 9999999999, attestationId: d.headlineRoute.attestationId });
  assert.equal(signRouteReceipt(r, generateKeypair()).verified, true);
});
test('guardrails diff and unsafe threshold flagged', () => {
  const s = simulateGuardrails({ capUsdc: '10' }, { capUsdc: '20', threshold: 1 });
  assert.equal(s.ok, false); assert.equal(s.diff.length, 2);
});
test('preflight catches expired and reused nonce', () => {
  const p = preflight({ amount: '1', nonce: 3, expiry: 1, vault: d.headlineRoute.vault }, d);
  assert.deepEqual(p.problems.map(x => x.code).sort(), [6, 7]);
});
