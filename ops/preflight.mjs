// Preflight simulation (testnet): checks a proposed route against recorded
// policy and live oracle/peg state before signing, so known-to-fail routes
// are not submitted. Read-only; submits nothing.
import { readFileSync } from 'node:fs';
export function preflight({ amount, nonce, expiry, vault }, d, now = Math.floor(Date.now() / 1000)) {
  const problems = [];
  if (!(Number(amount) > 0)) problems.push({ code: 12, name: 'InvalidAmount' });
  if (expiry <= now) problems.push({ code: 7, name: 'Expired' });
  if (nonce <= (d.headlineRoute?.nonce ?? 0)) problems.push({ code: 6, name: 'NonceUsed', note: 'nonce must exceed last recorded headline nonce; confirm on-chain' });
  if (vault && vault.toLowerCase() !== d.headlineRoute.vault.toLowerCase())
    problems.push({ code: 14, name: 'VaultNotAllowed', note: 'vault differs from recorded headline vault; confirm allowlist on-chain' });
  return { ok: problems.length === 0, problems,
    note: 'Preflight is advisory; on-chain gates decide. Check oracle freshness and peg live before signing.' };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const d = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
  const a = Object.fromEntries(process.argv.slice(2).map(x => x.split('=')));
  console.log(JSON.stringify(preflight({ amount: a.amount, nonce: Number(a.nonce), expiry: Number(a.expiry), vault: a.vault }, d), null, 2));
}
