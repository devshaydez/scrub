import assert from 'node:assert/strict'; import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { buildPacket, packetCsv } from '../audit-packet.mjs';
const d = JSON.parse(readFileSync(new URL('../../deployments.json', import.meta.url), 'utf8'));
test('packet carries headline route and fee arithmetic', () => {
  const p = buildPacket(d);
  assert.match(p.routeId, /^0x93bbfdd1/); assert.equal(p.cctpFeeUsdc, 0.06);
  assert.match(packetCsv(p), /step\.burn/);
});
