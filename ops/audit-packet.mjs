// Audit packet export from deployments.json: route receipt, hashes,
// verifier command. JSON default, --csv for CSV. No invented fields.
import { readFileSync } from 'node:fs';
export function buildPacket(d) {
  const h = d.headlineRoute;
  return {
    generatedFrom: 'deployments.json', network: d.network, routeId: '0x' + h.routeId,
    amountBurnedUsdc: h.amountBurnedUsdc, mintedUsdc: Number(h.mintedUsdc6dec) / 1e6,
    cctpFeeUsdc: Math.round((Number(h.amountBurnedUsdc) - Number(h.mintedUsdc6dec) / 1e6) * 1e6) / 1e6,
    irisStatus: h.irisStatus, vault: h.vault, contracts: d.contracts,
    steps: { attest: h.attestTx, burn: h.burnTx, mint: h.mintTx, credit: h.creditTx, supply: h.supplyTx },
    vaultFinal: h.stateFinal, attacks: d.attacks, tests: d.tests,
    verifierCommand: 'node cli/bin/scrub.js verify',
    limits: 'Testnet only. Trusted setup hackathon-grade. No audit claimed.',
  };
}
export function packetCsv(p) {
  const rows = [['field', 'value'], ['routeId', p.routeId], ['burnedUsdc', p.amountBurnedUsdc],
    ['mintedUsdc', p.mintedUsdc], ['cctpFeeUsdc', p.cctpFeeUsdc], ['irisStatus', p.irisStatus],
    ...Object.entries(p.steps).map(([k, v]) => [`step.${k}`, v]),
    ['verifierCommand', p.verifierCommand]];
  return rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const d = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
  const p = buildPacket(d);
  console.log(process.argv.includes('--csv') ? packetCsv(p) : JSON.stringify(p, null, 2));
}
