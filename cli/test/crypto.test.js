import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { signReport, signRoute } from '../src/commands.js';
import {
  ML_DSA_65_LENGTHS,
  generateKeypair,
  readKeypairFile,
  signMessage,
  verifyMessage,
  writeKeypairFile,
} from '../src/keys.js';
import { buildReportMessage } from '../src/messages.js';

test('ML-DSA-65 keygen sizes match FIPS 204 / Soroban host expectations', () => {
  const { publicKey, secretKey } = generateKeypair();
  assert.equal(publicKey.length, 1952);
  assert.equal(secretKey.length, 4032);
  assert.equal(ML_DSA_65_LENGTHS.signature, 3309);
});

test('sign/verify roundtrip over a REPORT message', () => {
  const keypair = generateKeypair();
  const message = buildReportMessage({
    router: 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK',
    epoch: 3,
    valuationPriceScaled: 9_999_000n,
    commitment: 'cd'.repeat(32),
    attestorId: 1,
    maxTotalAmount: 100_000_000n,
  });
  const signature = signMessage(message, keypair.secretKey);
  assert.equal(signature.length, 3309);
  assert.equal(verifyMessage(signature, message, keypair.publicKey), true);
});

test('flipped-bit signature fails local verify', () => {
  const keypair = generateKeypair();
  const message = buildReportMessage({
    router: 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK',
    epoch: 3,
    valuationPriceScaled: 9_999_000n,
    commitment: 'cd'.repeat(32),
    attestorId: 1,
    maxTotalAmount: 100_000_000n,
  });
  const signature = signMessage(message, keypair.secretKey);
  for (const index of [0, 100, signature.length - 1]) {
    const flipped = Uint8Array.from(signature);
    flipped[index] ^= 0x01;
    assert.equal(verifyMessage(flipped, message, keypair.publicKey), false, `bit flip at ${index}`);
  }
});

test('signature does not verify against a tampered message or wrong key', () => {
  const attestor = generateKeypair();
  const other = generateKeypair();
  const signed = signReport(
    { router: 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK', epoch: 1, valuation_price: '1.0000000', commitment: '00'.repeat(32), attestor_id: 1, max_total_amount: '100000000' },
    attestor,
  );
  const tampered = buildReportMessage({
    router: 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK',
    epoch: 2,
    valuationPriceScaled: 10_000_000n,
    commitment: '00'.repeat(32),
    attestorId: 1,
    maxTotalAmount: 100_000_000n,
  });
  assert.equal(verifyMessage(signed.signature, tampered, attestor.publicKey), false);
  assert.equal(verifyMessage(signed.signature, signed.message, other.publicKey), false);
});

test('route signing binds amount, vault, nonce and attestation id', () => {
  const treasurer = generateKeypair();
  const base = {
    router: 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK',
    amount: '10.5',
    dest: 'base-sepolia',
    vault: '0x3333333333333333333333333333333333333333',
    nonce: 9,
    expiry: 1_893_456_000,
    attestationId: 'ef'.repeat(32),
  };
  const signed = signRoute(base, treasurer);
  assert.equal(signed.destDomain, 6);
  assert.equal(verifyMessage(signed.signature, signed.message, treasurer.publicKey), true);
  const replayVariant = signRoute({ ...base, nonce: 10 }, treasurer);
  assert.notEqual(Buffer.from(replayVariant.message).toString('hex'), Buffer.from(signed.message).toString('hex'));
  assert.equal(verifyMessage(signed.signature, replayVariant.message, treasurer.publicKey), false);
});

test('keypair file write/read roundtrip, 0600 mode, overwrite refusal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scrub-keys-'));
  const path = join(dir, 'attestor.json');
  const keypair = generateKeypair();
  writeKeypairFile('attestor', keypair, { path });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const record = JSON.parse(readFileSync(path, 'utf8'));
  assert.match(record.warning, /TEST KEY ONLY/);
  assert.equal(record.publicKeyBytes, 1952);
  assert.equal(record.signatureBytes, 3309);
  const loaded = readKeypairFile(path);
  assert.deepEqual(loaded.publicKey, keypair.publicKey);
  assert.deepEqual(loaded.secretKey, keypair.secretKey);
  assert.throws(() => writeKeypairFile('attestor', keypair, { path }), /already exists/);
  writeKeypairFile('attestor', keypair, { path, force: true });
});
