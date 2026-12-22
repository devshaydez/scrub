import { headline } from './derive.js';
import { hasValue, fmtInt } from './format.js';

const STELLAR_RPC = 'https://soroban-testnet.stellar.org';
const STELLAR_HORIZON = 'https://horizon-testnet.stellar.org';
const BASE_RPCS = ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'];

async function fetchJson(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    let res;
    try {
      res = await fetch(url, { ...options, signal: ctrl.signal, cache: 'no-store' });
    } catch (err) {
      const e = new Error(err?.name === 'AbortError' ? 'Timed out after 12 seconds' : err?.message || 'Network request failed');
      e.kind = 'network';
      throw e;
    }
    if (!res.ok) {
      const e = new Error(`HTTP ${res.status}`);
      e.kind = 'http';
      e.status = res.status;
      throw e;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function baseRpc(method, params) {
  let last = null;
  for (const url of BASE_RPCS) {
    try {
      const out = await fetchJson(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (out.error) throw new Error(out.error.message || 'RPC error');
      return out.result;
    } catch (err) {
      last = err;
    }
  }
  throw last || new Error('No Base Sepolia RPC answered');
}

async function stellarHealth() {
  const out = await fetchJson(STELLAR_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }),
  });
  if (out.error) throw new Error(out.error.message || 'RPC error');
  const status = out.result?.status;
  if (status !== 'healthy') throw new Error(`RPC status: ${status || 'unknown'}`);
  return `healthy · latest ledger ${fmtInt(out.result.latestLedger)}`;
}

async function horizonTx(hash) {
  if (!hasValue(hash)) throw new Error('No transaction hash is recorded in deployments.json');
  const out = await fetchJson(`${STELLAR_HORIZON}/transactions/${hash}`);
  if (out.successful !== true) throw new Error('Horizon reports the transaction as unsuccessful');
  return `successful · ledger ${fmtInt(out.ledger)}`;
}

async function vaultCode(vault) {
  if (!hasValue(vault)) throw new Error('No vault address is recorded in deployments.json');
  const code = await baseRpc('eth_getCode', [vault, 'latest']);
  if (!code || code === '0x') throw new Error('No contract code at the recorded vault address');
  return `${fmtInt((code.length - 2) / 2)} bytes of code at the vault`;
}

async function baseReceipt(hash, recordedBlock) {
  if (!hasValue(hash)) throw new Error('No transaction hash is recorded in deployments.json');
  const out = await baseRpc('eth_getTransactionReceipt', [hash]);
  if (!out) throw new Error('No receipt was returned');
  if (out.status !== '0x1') throw new Error(`Receipt status ${out.status || 'unknown'}`);
  const block = out.blockNumber ? parseInt(out.blockNumber, 16) : null;
  if (hasValue(recordedBlock) && block !== Number(recordedBlock)) {
    throw new Error(`Block ${fmtInt(block)} does not match the recorded ${fmtInt(recordedBlock)}`);
  }
  return `status 0x1 · block ${fmtInt(block)}${hasValue(recordedBlock) ? ' · matches the record' : ''}`;
}

export function liveCheckSpecs(d) {
  const h = headline(d);
  return [
    { label: 'Stellar RPC health', run: stellarHealth },
    { label: 'Stellar attestation transaction', run: () => horizonTx(h.attestTx) },
    { label: 'Stellar burn transaction', run: () => horizonTx(h.burnTx) },
    { label: 'Base vault contract', run: () => vaultCode(h.vault) },
    { label: 'Base mint transaction', run: () => baseReceipt(h.mintTx, h.mintBlock) },
    { label: 'Base credit transaction', run: () => baseReceipt(h.creditTx, h.creditBlock) },
    { label: 'Base supply transaction', run: () => baseReceipt(h.supplyTx, h.supplyBlock) },
  ];
}

export async function runLiveSpecs(specs) {
  return Promise.all(
    specs.map(async (c) => {
      try {
        return { ok: true, unreachable: false, detail: await c.run() };
      } catch (err) {
        const msg = err?.message || String(err);
        const unreachable = err?.kind === 'network' || (err?.kind === 'http' && err.status !== 404);
        return { ok: false, unreachable, detail: msg };
      }
    })
  );
}
