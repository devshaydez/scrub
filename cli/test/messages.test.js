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

const ROUTER = 'CCVOPA4ZQ7G7TITWRYQQ4B4GGU5F4ZAPV3BZ2VCGA3IVZCOUN37ASHRK';
test('REPORT message layout is deterministic (golden hex, 183 bytes)', () => {
  const msg = buildReportMessage({
    router: ROUTER,
    epoch: 1,
    valuationPriceScaled: 10_000_000n, // 1.0000000 scaled 1e7
    commitment: '00'.repeat(31) + '01',
    attestorId: 7,
    maxTotalAmount: 100_000_000n,
  });
  assert.equal(msg.length, 183);
  assert.equal(
    bytesToHex(msg),
    '53435255423a5245504f52543a5632cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd4724343564f5041345a5137473754495457525951513442344747553546345a41505633425a32564347413349565a434f554e3337415348524b00000000000000010000000000000000000000000098968000000000000000000000000000000000000000000000000000000000000000010000000700003a9800000000000000000000000005f5e100',
  );
});

test('ROUTE message layout is deterministic (golden hex, 206 bytes)', () => {
  const msg = buildRouteMessage({
    router: ROUTER,
    amountScaled: 105_000_000n, // 10.5000000 scaled 1e7
    destDomain: 6, // Base Sepolia CCTP domain
    vault: '0x1111111111111111111111111111111111111111',
    nonce: 42,
    expiry: 1_893_456_000,
    attestationId: 'ab'.repeat(32),
  });
  assert.equal(msg.length, 206);
  assert.equal(
    bytesToHex(msg),
    '53435255423a524f5554453a5632cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd4724343564f5041345a5137473754495457525951513442344747553546345a41505633425a32564347413349565a434f554e3337415348524b00000000000000000000000006422c40000000060000000000000000000000001111111111111111111111111111111111111111000000000000002a0000000070dbd880abababababababababababababababababababababababababababababababab00000000',
  );
});

test('domain separators differ so report and route signatures cannot be replayed across contexts', () => {
  const report = buildReportMessage({ router: ROUTER, epoch: 0, valuationPriceScaled: 0n, commitment: '00'.repeat(32), attestorId: 0, maxTotalAmount: 0n });
  const route = buildRouteMessage({
    router: ROUTER,
    amountScaled: 0n,
    destDomain: 6,
    vault: '0x0000000000000000000000000000000000000000',
    nonce: 0,
    expiry: 0,
    attestationId: '00'.repeat(32),
  });
  assert.equal(new TextDecoder().decode(report.slice(0, 15)), 'SCRUB:REPORT:V2');
  assert.equal(new TextDecoder().decode(route.slice(0, 14)), 'SCRUB:ROUTE:V2');
  // Bound to network and router: changing either changes the message.
  const otherRouter = buildReportMessage({ router: 'CB76NPVZT4PIB57ACIRYASH2HPLYDOK3ABCXI2JAGYZEMGOBBI27W3XB', epoch: 0, valuationPriceScaled: 0n, commitment: '00'.repeat(32), attestorId: 0, maxTotalAmount: 0n });
  const otherNetwork = buildReportMessage({ router: ROUTER, networkPassphrase: 'Public Global Stellar Network ; September 2015', epoch: 0, valuationPriceScaled: 0n, commitment: '00'.repeat(32), attestorId: 0, maxTotalAmount: 0n });
  assert.notEqual(bytesToHex(otherRouter), bytesToHex(report));
  assert.notEqual(bytesToHex(otherNetwork), bytesToHex(report));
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
    () => buildReportMessage({ router: ROUTER, epoch: -1, valuationPriceScaled: 0n, commitment: '00'.repeat(32), attestorId: 1, maxTotalAmount: 0n }),
    /outside u64 range/,
  );
  assert.throws(
    () => buildReportMessage({ router: ROUTER, epoch: 1, valuationPriceScaled: 0n, commitment: '00'.repeat(31), attestorId: 1, maxTotalAmount: 0n }),
    /expected 32 bytes/,
  );
});
