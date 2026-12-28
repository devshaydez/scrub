import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cmdAttack, cmdAttest, cmdDemo, cmdErrors, cmdRoute, cmdVerify } from '../src/commands.js';
import { generateKeypair, writeKeypairFile } from '../src/keys.js';

// A deployments path that definitely does not exist: the honest-unverified
// state every command must handle before contracts are deployed.
const NO_DEPLOYMENTS = join(mkdtempSync(join(tmpdir(), 'scrub-none-')), 'deployments.json');

function capture() {
  const lines = [];
  return {
    io: { log: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')) },
    text: () => lines.join('\n'),
  };
}

function tempKey(role) {
  const dir = mkdtempSync(join(tmpdir(), 'scrub-cmd-'));
  const path = join(dir, `${role}.json`);
  writeKeypairFile(role, generateKeypair(), { path });
  return path;
}

test('demo without deployments.json: 5 steps, UNVERIFIED, adapters not invoked, no yield accrued, exit non-zero, no fake hash', async () => {
  const { io, text } = capture();
  const code = await cmdDemo({ deploymentsPath: NO_DEPLOYMENTS }, io);
  assert.notEqual(code, 0);
  const out = text();
  for (const step of ['[1/5]', '[2/5]', '[3/5]', '[4/5]', '[5/5]']) assert.ok(out.includes(step), step);
  assert.match(out, /UNVERIFIED/);
  assert.match(out, /Axelar and LayerZero adapters are not invoked in this walkthrough/);
  assert.match(out, /Vault yield: not accrued in this walkthrough/);
  assert.match(out, /Scrub demo/);
  assert.match(out, /No stablecoin leaves the treasury unless reserves are proven and oracles agree\./);
  assert.match(out, /RESULT: UNVERIFIED, not deployed yet/);
  assert.match(out, /Vault yield: real Aave v3 testnet supply\./);
  // No invented transaction hash anywhere in the output.
  assert.doesNotMatch(out, /\b[0-9a-f]{64}\b/);
});

test('verify without deployments.json exits non-zero saying unverified', async () => {
  const { io, text } = capture();
  const code = await cmdVerify({ deploymentsPath: NO_DEPLOYMENTS }, io);
  assert.notEqual(code, 0);
  assert.match(text(), /UNVERIFIED: no router contract id/);
});

test('attack without deployments.json prints 9 scenarios with expected errors, UNVERIFIED, exit non-zero', async () => {
  const { io, text } = capture();
  const code = await cmdAttack({ deploymentsPath: NO_DEPLOYMENTS }, io);
  assert.notEqual(code, 0);
  const out = text();
  for (const expected of [
    'E_BAD_PROOF',
    'E_COMMITMENT_MISMATCH',
    'E_QUORUM_FAILED',
    'E_STALE_ORACLE',
    'Host trap (ML-DSA-65 verify panics; NOT an error code)',
    'E_NONCE_USED',
    'E_EXPIRED',
    'E_POLICY_LIMIT',
    'E_PAUSED',
  ]) {
    assert.ok(out.includes(expected), expected);
  }
  assert.equal((out.match(/result: UNVERIFIED/g) ?? []).length, 9);
  assert.match(out, /each blocked by a named gate/);
  assert.match(out, /Gate 1: ZK reserves proof bound to signed report/);
  assert.match(out, /Gate 4: policy\/circuit breaker/);
  assert.match(out, /RESULT: UNVERIFIED\/FAILED/);
});

test('attest without deployments.json signs locally, prints payload, UNVERIFIED not submitted, exit non-zero', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scrub-report-'));
  const reportPath = join(dir, 'report.json');
  writeFileSync(
    reportPath,
    JSON.stringify({ router: 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK', epoch: 1, valuation_price: '1.0000000', commitment: 'ab'.repeat(32), attestor_id: 1, max_total_amount: '100000000' }),
  );
  const { io, text } = capture();
  const code = await cmdAttest(
    { reportPath, keyPath: tempKey('attestor'), deploymentsPath: NO_DEPLOYMENTS },
    io,
  );
  assert.notEqual(code, 0);
  const out = text();
  assert.match(out, /local verify: OK/);
  assert.match(out, /signature \(3309 bytes\)/);
  assert.match(out, /UNVERIFIED: no router deployment found/);
  assert.match(out, /NOT submitted on-chain/);
});

test('route without deployments.json signs locally, UNVERIFIED not submitted, exit non-zero', async () => {
  const { io, text } = capture();
  const code = await cmdRoute(
    {
      amount: '10.5',
      dest: 'base-sepolia',
      vault: '0x4444444444444444444444444444444444444444',
      nonce: 1,
      expiry: 1_893_456_000,
      attestationId: 'cd'.repeat(32),
      keyPath: tempKey('treasurer'),
      deploymentsPath: NO_DEPLOYMENTS,
    },
    io,
  );
  assert.notEqual(code, 0);
  const out = text();
  assert.match(out, /CCTP domain 6; Stellar source domain 27/);
  assert.match(out, /local verify: OK/);
  assert.match(out, /UNVERIFIED: no router deployment found/);
  assert.match(out, /NOT submitted on-chain/);
});

test('attack with recorded passing results in deployments.json exits zero and labels the source', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scrub-dep-'));
  const deploymentsPath = join(dir, 'deployments.json');
  const names = [
    'Reserves below liabilities',
    'Proof for a different report',
    'Only one oracle agrees',
    'Stale oracle plus outlier oracle',
    'Flipped bit in treasurer signature',
    'Replayed route nonce',
    'Expired route authorization',
    'Amount over policy cap',
    'Route while router is paused',
  ];
  writeFileSync(
    deploymentsPath,
    JSON.stringify({
      network: 'testnet',
      contracts: { router: 'C_FIXTURE_NOT_A_REAL_CONTRACT' },
      attacks: names.map((name) => ({ name, expected: 'x', result: 'pass', detail: 'recorded fixture' })),
    }),
  );
  const { io, text } = capture();
  const code = await cmdAttack({ deploymentsPath }, io);
  assert.equal(code, 0);
  assert.match(text(), /recorded in deployments\.json/);
  assert.match(text(), /RESULT: all 9 attack scenarios/);
});

test('error registry covers codes 1-25 with plain English', () => {
  const { io, text } = capture();
  assert.equal(cmdErrors({}, io), 0);
  for (let c = 1; c <= 25; c++) assert.match(text(), new RegExp(`#${c} `));
  const one = capture();
  assert.equal(cmdErrors({ code: 19 }, one.io), 0);
  assert.match(one.text(), /PegBroken/);
});

test('fetchJson retries transient failures then succeeds', async () => {
  const { fetchJson } = await import('../src/stellar.js');
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls < 3) throw new Error('socket reset');
    return { status: 200, ok: true, text: async () => '{"ok":true}' };
  };
  try {
    const res = await fetchJson('https://example.invalid/rpc');
    assert.equal(res.body.ok, true);
    assert.equal(calls, 3);
  } finally { globalThis.fetch = original; }
});

test('fetchJson and wasm hash network failure is distinct NETWORK UNREACHABLE', async () => {
  const { contractWasmHash, fetchJson, NetworkUnreachableError } = await import('../src/stellar.js');
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('getaddrinfo ENOTFOUND'); };
  try {
    await assert.rejects(fetchJson('https://example.invalid/rpc'), (err) => {
      assert.ok(err instanceof NetworkUnreachableError);
      assert.equal(err.code, 'NETWORK_UNREACHABLE');
      assert.match(err.message, /not a failed check/);
      return true;
    });
    // The wasm hash read must classify an outage the same way, so
    // `scrub verify` prints UNREACHABLE for it, never FAIL.
    await assert.rejects(
      contractWasmHash('CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK'),
      (err) => {
        assert.ok(err instanceof NetworkUnreachableError);
        assert.equal(err.code, 'NETWORK_UNREACHABLE');
        assert.match(err.message, /NETWORK UNREACHABLE/);
        return true;
      },
    );
  } finally { globalThis.fetch = original; }
});
