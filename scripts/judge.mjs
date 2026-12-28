#!/usr/bin/env node
// Offline judge command for Scrub.
//
//   node scripts/judge.mjs          full recorded-evidence recheck
//   node scripts/judge.mjs --fast   same checks (all are local and fast)
//
// No network, no keys, no dependencies: this reads only deployments.json
// next to the repo root and rechecks the recorded evidence for internal
// consistency (counts, hashes present and well formed, fee arithmetic,
// routeId consistency, test-count arithmetic). It does not contact any
// chain, so it proves the record is coherent, not that a hash is live.
// Live verification stays with: node cli/bin/scrub.js verify
//
// Exit codes: 0 = every check passed, 1 = a check failed,
//             2 = bad usage or unreadable deployments.json.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node scripts/judge.mjs [--fast]');
  console.log('Offline recheck of recorded evidence in deployments.json. No network, no keys.');
  process.exit(0);
}
const unknown = args.filter((a) => a !== '--fast');
if (unknown.length > 0) {
  console.error(`FAIL unknown argument(s): ${unknown.join(' ')} (expected --fast or --help)`);
  process.exit(2);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let d;
try {
  d = JSON.parse(readFileSync(join(root, 'deployments.json'), 'utf8'));
} catch (err) {
  console.error(`FAIL could not read deployments.json: ${err.message}`);
  process.exit(2);
}

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`PASS ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    failed += 1;
    console.log(`FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

const isStellarHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const isEvmHash = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v);
const isAnyHash = (v) => isStellarHash(v) || isEvmHash(v);
const h = d.headlineRoute ?? {};

// 1. Evidence matrix: exactly 52 rows, 21 PASS, 31 BLOCKED, recounted.
const matrix = d.evidenceMatrix ?? {};
const rows = Array.isArray(matrix.rows) ? matrix.rows : [];
const passRows = rows.filter((r) => r.result === 'PASS').length;
const blockedRows = rows.filter((r) => r.result === 'BLOCKED').length;
check('evidence matrix has 52 rows', rows.length === 52 && matrix.total === 52,
  `rows=${rows.length} declared total=${matrix.total}`);
check('evidence matrix recount is 21 PASS and 31 BLOCKED',
  passRows === 21 && blockedRows === 31 && matrix.pass === 21 && matrix.blocked === 31,
  `recounted ${passRows} PASS / ${blockedRows} BLOCKED, declared ${matrix.pass}/${matrix.blocked}`);
check('every matrix row result is PASS or BLOCKED',
  rows.every((r) => r.result === 'PASS' || r.result === 'BLOCKED'));
const hashedRows = rows.filter((r) => isAnyHash(r.hash)).length;
const nullHashRows = rows.filter((r) => r.hash === null).map((r) => r.name);
check('matrix row hashes are well formed where present',
  rows.every((r) => r.hash === null || isAnyHash(r.hash)),
  `${hashedRows} hashed, ${nullHashRows.length} without a tx hash: ${nullHashRows.join('; ')}`);

// 2. Recorded attacks: every one BLOCKED.
const attacks = Array.isArray(d.attacks) ? d.attacks : [];
check('all recorded attacks are BLOCKED',
  attacks.length > 0 && attacks.every((a) => a.result === 'BLOCKED'),
  `${attacks.filter((a) => a.result === 'BLOCKED').length}/${attacks.length} BLOCKED`);

// 3. Headline route hashes present and well formed.
const stellarHeadline = {
  attestTx: h.attestTx,
  burnTx: h.burnTx,
  fundingSwapTx: h.funding?.swapTx,
  fundingTransferTx: h.funding?.transferTx,
  axelarSendTx: h.axelar?.sendTx,
  layerzeroSendTx: h.layerzero?.sendTx,
};
const evmHeadline = {
  mintTx: h.mintTx,
  creditTx: h.creditTx,
  supplyTx: h.supplyTx,
  axelarApproveTx: h.axelar?.approveTx,
  axelarExecuteTx: h.axelar?.executeTx,
  layerzeroDeliveryTx: h.layerzero?.deliveryTx,
};
const badStellar = Object.entries(stellarHeadline).filter(([, v]) => !isStellarHash(v)).map(([k]) => k);
const badEvm = Object.entries(evmHeadline).filter(([, v]) => !isEvmHash(v)).map(([k]) => k);
check('headline Stellar hashes present (attest, burn, funding, Axelar send, LayerZero send)',
  badStellar.length === 0, badStellar.length ? `missing/bad: ${badStellar.join(', ')}` : `${Object.keys(stellarHeadline).length} hashes`);
check('headline EVM hashes present (mint, credit, supply, Axelar approve/execute, LayerZero delivery)',
  badEvm.length === 0, badEvm.length ? `missing/bad: ${badEvm.join(', ')}` : `${Object.keys(evmHeadline).length} hashes`);
check('headline attestationId, reportCommitment and routeId are 32-byte hex',
  isStellarHash(h.attestationId) && isStellarHash(h.reportCommitment) && isStellarHash(h.routeId));

// 4. Burn/mint fee arithmetic: 1.00 burned = 0.94 minted + 0.06 fee.
const burned6 = Math.round(Number(h.amountBurnedUsdc) * 1e6);
const minted6 = Number(h.mintedUsdc6dec);
const fee6 = Number(h.cctpFeeUsdc6dec);
check('burn = minted + fee (1.00 = 0.94 + 0.06 USDC)',
  burned6 === 1000000 && minted6 === 940000 && fee6 === 60000 && minted6 + fee6 === burned6,
  `burned=${burned6} minted=${minted6} fee=${fee6} in 6-decimal units`);
check('top-level cctpMintedUsdc6dec matches headline minted amount',
  Number(d.cctpMintedUsdc6dec) === minted6, `recorded ${d.cctpMintedUsdc6dec}`);
check('vault position principal and supplied totalAssets equal minted amount',
  Number(h.position?.principal) === minted6 && Number(h.stateAfterSupply?.totalAssets) === minted6);

// 5. routeId consistency across the record.
check('top-level routeId equals headline routeId',
  d.routeId === h.routeId && isStellarHash(d.routeId), `routeId=${d.routeId}`);
check('headline credit is recorded against the same routeId',
  h.creditedRoutesRouteId === true);
check('tx index agrees with headline (attest, cctpBurn, cctpMint)',
  d.txs?.attest === h.attestTx && d.txs?.cctpBurn === h.burnTx && d.txs?.cctpMint === h.mintTx);
check('nextNonce is past the headline route nonce',
  Number.isInteger(d.nextNonce) && Number.isInteger(h.nonce) && d.nextNonce > h.nonce,
  `headline nonce=${h.nonce} nextNonce=${d.nextNonce}`);
const matrixBurn = rows.find((r) => r.name === 'route CCTP burn');
const matrixMint = rows.find((r) => r.name === 'CCTP mint into vault');
check('matrix headline burn/mint rows carry the headline hashes',
  matrixBurn?.hash === h.burnTx && matrixMint?.hash === h.mintTx);

// 6. Quorum, timing and reserve arithmetic recorded with the headline.
const quorum = h.oraclePricesAtAttest?.quorum?.[0] ?? {};
check('recorded oracle quorum at attest: at least 2 agree, 2 fresh, 2 peg readings in band',
  quorum.agree_count >= 2 && quorum.fresh_count >= 2 && quorum.peg_agree_count >= 2,
  `agree=${quorum.agree_count} fresh=${quorum.fresh_count} peg=${quorum.peg_agree_count}`);
const t = h.timing ?? {};
const spanSeconds = (Date.parse(t.supplyUtc) - Date.parse(t.attestUtc)) / 1000;
check('headline timing attest to supply matches recorded seconds',
  Number.isFinite(spanSeconds) && spanSeconds === t.attestToSupplySeconds,
  `${spanSeconds}s recorded=${t.attestToSupplySeconds}s`);
const reserve = d.reserveCheck?.evidence ?? {};
check('reserve evidence: drained balance below required, refilled balance covers it',
  BigInt(reserve.balanceDrained ?? '0') < BigInt(reserve.requiredUsdStroops ?? '0') &&
  BigInt(reserve.balanceAfter ?? '0') >= BigInt(reserve.requiredUsdStroops ?? '0') &&
  reserve.blockedError === 'ReserveShortfall #34',
  `required=${reserve.requiredUsdStroops} drained=${reserve.balanceDrained} after=${reserve.balanceAfter}`);
check('recovery delay is 48 hours and early execution was blocked',
  d.recovery?.delaySecs === 172800 && d.recovery?.earlyExecuteError === 'RecoveryTooEarly #27' &&
  isStellarHash(d.recovery?.earlyExecuteTx));

// 7. Recorded test counts sum to the recorded total.
const tests = d.tests ?? {};
const parts = ['contract', 'cli', 'circuit', 'evm', 'ops'];
const partSum = parts.reduce((sum, k) => sum + (Number(tests[k]) || 0), 0);
check('recorded test counts sum to recorded total',
  parts.every((k) => Number.isInteger(tests[k]) && tests[k] > 0) && partSum === tests.total,
  `${parts.map((k) => `${k}=${tests[k]}`).join(' + ')} = ${partSum}, total=${tests.total}`);

// 8. Contract IDs present.
const contractIds = Object.entries(d.contracts ?? {});
check('contract IDs recorded for router, quorum, registry and adapters',
  ['router', 'quorum', 'attestorRegistry', 'axelarAdapter', 'layerzeroAdapter']
    .every((k) => typeof d.contracts?.[k] === 'string' && d.contracts[k].length >= 40),
  `${contractIds.length} contract entries`);

console.log(`RESULT: ${failed === 0 ? 'all offline recorded-evidence checks passed' : 'recorded-evidence checks FAILED'} (${passed} passed, ${failed} failed, no network used)`);
process.exit(failed === 0 ? 0 : 1);
