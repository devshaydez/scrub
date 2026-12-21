// Indexer (testnet): reads Stellar RPC latest ledger + router events and
// Base Sepolia block + vault totalAssets, writes a freshness-stamped
// snapshot. Public RPC; reorg handling is limited to reporting block height
// and read time so stale data is visible, never hidden.
import { readFileSync, writeFileSync } from 'node:fs';
const STELLAR_RPC = 'https://soroban-testnet.stellar.org';
const BASE_RPC = 'https://sepolia.base.org';
async function rpc(url, method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result;
}
export async function indexOnce(d) {
  const health = await rpc(STELLAR_RPC, 'getHealth', {});
  const events = await rpc(STELLAR_RPC, 'getEvents', { startLedger: health.latestLedger - 1000,
    filters: [{ type: 'contract', contractIds: [d.contracts.router] }], pagination: { limit: 20 } }).catch(e => ({ error: String(e.message) }));
  const baseBlock = Number(await rpc(BASE_RPC, 'eth_blockNumber', []));
  const totalAssetsCall = await rpc(BASE_RPC, 'eth_call',
    [{ to: d.headlineRoute.vault, data: '0x01e1d114' }, 'latest']).catch(() => null); // totalAssets()
  return { readAtUtc: new Date().toISOString(), stellarLatestLedger: health.latestLedger,
    baseBlock, routerEventsRecent: events.events?.length ?? 'unavailable',
    vaultTotalAssets: totalAssetsCall ? Number(BigInt(totalAssetsCall)).toString() : 'unavailable',
    dataAsOf: `Stellar ledger ${health.latestLedger}, Base block ${baseBlock}` };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const d = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
  const snap = await indexOnce(d);
  if (process.argv.includes('--write')) writeFileSync(new URL('./index-snapshot.json', import.meta.url), JSON.stringify(snap, null, 2));
  console.log(JSON.stringify(snap, null, 2));
}
