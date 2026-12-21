// Alerting checks (testnet): attestor threshold recorded, peg/quorum state
// from deployments, vault backing vs totalAssets, stuck CCTP (Iris status),
// cap utilisation unavailable without on-chain policy read (labeled).
// Webhook: POST JSON to SCRUB_ALERT_WEBHOOK if set (Slack/PagerDuty style).
import { readFileSync } from 'node:fs';
export function runChecks(d) {
  const h = d.headlineRoute, sf = h.stateFinal || {};
  const backing = BigInt(sf.backing || 0), assets = BigInt(sf.totalAssets || 0);
  return [
    { name: 'attestor threshold', ok: null, detail: 'unavailable: 2-of-3 recorded in deployments.json; live liveness not read' },
    { name: 'peg gate', ok: null, detail: 'unavailable: production route passed peg gate; live peg not read by this check' },
    { name: 'vault backing >= totalAssets', ok: backing >= assets, detail: `backing ${sf.backing}, totalAssets ${sf.totalAssets}` },
    { name: 'CCTP not stuck', ok: h.irisStatus === 'complete', detail: `Iris status ${h.irisStatus}` },
    { name: 'cap utilisation', ok: null, detail: 'unavailable without on-chain policy read' },
  ];
}
export async function sendWebhook(checks, url = process.env.SCRUB_ALERT_WEBHOOK) {
  if (!url) return { sent: false, reason: 'SCRUB_ALERT_WEBHOOK not set' };
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Scrub testnet checks', checks }) });
  return { sent: r.ok, status: r.status };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const d = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
  const checks = runChecks(d);
  console.log(JSON.stringify({ checks, webhook: await sendWebhook(checks) }, null, 2));
  if (checks.some(c => c.ok === false)) process.exitCode = 1;
}
