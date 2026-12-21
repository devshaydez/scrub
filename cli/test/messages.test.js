import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildReportMessage,
  buildRouteMessage,
  bytesToHex,
  formatScaled1e7,
  i128be,
  padEvmAddress,
  parseScaled1e7,
} from '../src/messages.js';

test('REPORT message layout is deterministic (golden hex, 80 bytes)', () => {
  const msg = buildReportMessage({
    epoch: 1,
    valuationPriceScaled: 10_000_000n, // 1.0000000 scaled 1e7
    commitment: '00'.repeat(31) + '01',
    attestorId: 7,
  });
  assert.equal(msg.length, 80);
  assert.equal(
    bytesToHex(msg),
    // "ROUTER:REPORT:V1" || epoch u64 BE || valuation i128 BE || commitment 32B || attestor_id u32 BE || min_ratio_bps u32 BE (default 15000)
    '524f555445523a5245504f52543a5631' +
      '0000000000000001' +
      '00000000000000000000000000989680' +
      '0000000000000000000000000000000000000000000000000000000000000001' +
      '00000007' +
      '00003a98',
  );
});

test('ROUTE message layout is deterministic (golden hex, 119 bytes)', () => {
  const msg = buildRouteMessage({
    amountScaled: 105_000_000n, // 10.5000000 scaled 1e7
    destDomain: 6, // Base Sepolia CCTP domain
    vault: '0x1111111111111111111111111111111111111111',
    nonce: 42,
    expiry: 1_893_456_000,
    attestationId: 'ab'.repeat(32),
  });
  assert.equal(msg.length, 119);
  assert.equal(
    bytesToHex(msg),
    // "ROUTER:ROUTE:V1" || amount i128 BE || dest_domain u32 BE || vault padded 32B
    // || nonce u64 BE || expiry u64 BE || attestation_id 32B || rail u32 BE (default 0)
    '524f555445523a524f5554453a5631' +
      '00000000000000000000000006422c40' +
      '00000006' +
      '0000000000000000000000001111111111111111111111111111111111111111' +
      '000000000000002a' +
      '0000000070dbd880' +
      'ab'.repeat(32) +
      '00000000',
  );
});

test('domain separators differ so report and route signatures cannot be replayed across contexts', () => {
  const report = buildReportMessage({ epoch: 0, valuationPriceScaled: 0n, commitment: '00'.repeat(32), attestorId: 0 });
  const route = buildRouteMessage({
    amountScaled: 0n,
    destDomain: 6,
    vault: '0x0000000000000000000000000000000000000000',
    nonce: 0,
    expiry: 0,
    attestationId: '00'.repeat(32),
  });
  assert.equal(new TextDecoder().decode(report.slice(0, 16)), 'ROUTER:REPORT:V1');
  assert.equal(new TextDecoder().decode(route.slice(0, 15)), 'ROUTER:ROUTE:V1');
});

test('i128 big-endian two complement encoding', () => {
  assert.equal(bytesToHex(i128be(0n)), '00'.repeat(16));
  assert.equal(bytesToHex(i128be(-1n)), 'ff'.repeat(16));
  assert.equal(bytesToHex(i128be(-10_000_000n)), 'fffffffffffffffffffffffff f676980'.replace(' ', ''));
  assert.throws(() => i128be(2n ** 127n), /outside i128 range/);
});

test('parseScaled1e7 / formatScaled1e7 roundtrip and precision guard', () => {
  assert.equal(parseScaled1e7('1.0000000'), 10_000_000n);
  assert.equal(parseScaled1e7('10.5'), 105_000_000n);
  assert.equal(parseScaled1e7('0'), 0n);
  assert.equal(parseScaled1e7('-2.25'), -22_500_000n);
  assert.equal(formatScaled1e7(105_000_000n), '10.5000000');
  assert.equal(formatScaled1e7(-22_500_000n), '-2.2500000');
  assert.throws(() => parseScaled1e7('1.00000001'), /more than 7 decimal places/);
  assert.throws(() => parseScaled1e7('ten'), /expected a decimal/);
});

test('padEvmAddress left-pads 20-byte address to 32 bytes', () => {
  const padded = padEvmAddress('0x2222222222222222222222222222222222222222');
  assert.equal(padded.length, 32);
  assert.equal(bytesToHex(padded), '00'.repeat(12) + '22'.repeat(20));
  assert.throws(() => padEvmAddress('0x1234'), /expected 20 bytes/);
});

test('field validation rejects wrong widths', () => {
  assert.throws(
    () => buildReportMessage({ epoch: -1, valuationPriceScaled: 0n, commitment: '00'.repeat(32), attestorId: 1 }),
    /outside u64 range/,
  );
  assert.throws(
    () => buildReportMessage({ epoch: 1, valuationPriceScaled: 0n, commitment: '00'.repeat(31), attestorId: 1 }),
    /expected 32 bytes/,
  );
});
