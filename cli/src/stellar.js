// Stellar testnet access: public RPC/Horizon reads for the standalone
// verifier, and `stellar contract invoke` submission for attest/route.
//
// Submission depends on the router contract's actual function names and
// argument names, which are owned by the contract side. The defaults below
// (attest / route with the argument names in cli/README.md) can be
// overridden in deployments.json under "cli": { "attestFunction": "...",
// "routeFunction": "...", "sourceAccount": "..." } or via env vars
// SCRUB_SOURCE_ACCOUNT. If submission fails, the exact stellar-cli
// error is surfaced; nothing is reported as submitted unless the CLI
// exits 0 and prints a transaction hash we can show.
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const RPC_URL = process.env.SCRUB_RPC_URL || 'https://soroban-testnet.stellar.org';
export const HORIZON_URL = process.env.SCRUB_HORIZON_URL || 'https://horizon-testnet.stellar.org';
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

export function stellarExpertContractUrl(id) {
  return `https://stellar.expert/explorer/testnet/contract/${id}`;
}
export function stellarExpertTxUrl(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
export function baseSepoliaTxUrl(hash) {
  return `https://sepolia.basescan.org/tx/${hash}`;
}
export function baseSepoliaAddressUrl(address) {
  return `https://sepolia.basescan.org/address/${address}`;
}

export class NetworkUnreachableError extends Error {
  constructor(url, cause) {
    super(`NETWORK UNREACHABLE: ${url} did not answer after retries (${cause?.message ?? cause}). This is a connectivity failure, not a failed check.`);
    this.name = 'NetworkUnreachableError';
    this.code = 'NETWORK_UNREACHABLE';
  }
}
export async function fetchJson(url, options = {}) {
  // Public RPC rate limits are transient: retry 429/5xx and network errors
  // with backoff, then surface the final status clearly to the caller.
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* caller reports snippet */ }
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        continue;
      }
      return { status: res.status, ok: res.ok, body, text };
    } catch (err) {
      lastError = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw new NetworkUnreachableError(url, lastError);
}

export async function rpcCall(method, params = {}) {
  const { status, body, text } = await fetchJson(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  // fetchJson already retried 429/5xx; a final one is an outage or rate
  // limit, not a failed check, so classify it like a network failure.
  if (status === 429 || status >= 500) {
    throw new NetworkUnreachableError(RPC_URL, new Error(`RPC ${method}: HTTP ${status} after retries`));
  }
  if (!body) throw new Error(`RPC ${method}: HTTP ${status}, non-JSON response: ${text.slice(0, 200)}`);
  if (body.error) throw new Error(`RPC ${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}

export async function horizonGet(path) {
  return fetchJson(`${HORIZON_URL}${path}`);
}

/**
 * Check that a contract instance ledger entry exists on testnet, using the
 * RPC getLedgerEntries method with a contract-instance key built via
 * @stellar/stellar-sdk XDR. Returns { exists, latestLedger }.
 */
export async function contractExists(contractId) {
  const sdk = await import('@stellar/stellar-sdk');
  if (!sdk.StrKey.isValidContract(contractId)) {
    throw new Error(`"${contractId}" is not a valid Stellar contract id (C...)`);
  }
  const contract = new sdk.Contract(contractId);
  // Contract-instance ledger key (SDK v17: durability is an enum value,
  // not a factory function).
  const key = sdk.xdr.LedgerKey.contractData(
    new sdk.xdr.LedgerKeyContractData({
      contract: contract.address().toScAddress(),
      key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: sdk.xdr.ContractDataDurability.persistent,
    }),
  );
  const result = await rpcCall('getLedgerEntries', { keys: [key.toXDR('base64')] });
  const entries = result?.entries ?? [];
  return { exists: entries.length > 0, latestLedger: result?.latestLedger ?? null };
}

export async function getTransactionRpc(hash) {
  return rpcCall('getTransaction', { hash });
}

export async function getEventsForContract(contractId, startLedger) {
  const params = {
    filters: [{ type: 'contract', contractIds: [contractId] }],
    pagination: { limit: 100 },
  };
  if (startLedger) params.startLedger = startLedger;
  return rpcCall('getEvents', params);
}

function stellarBinary() {
  return process.env.STELLAR_BIN || join(homedir(), '.local', 'bin', 'stellar');
}

function runStellar(args) {
  return new Promise((resolve) => {
    execFile(stellarBinary(), args, { timeout: 180_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: stdout ?? '',
        stderr: stderr ?? '',
        spawnError: err && err.code === 'ENOENT' ? `stellar binary not found at ${stellarBinary()}` : null,
      });
    });
  });
}

/**
 * Submit a contract invocation via stellar-cli.
 * args is an object of --name value pairs (values already stringified;
 * byte arrays as lowercase hex without 0x, per cli/README.md assumptions).
 * Returns { ok, txHash, stdout, stderr, command } and never throws for a
 * failed invocation; the caller decides how to report it.
 */
export async function invokeContract({ contractId, functionName, args, sourceAccount, network = 'testnet' }) {
  const cliArgs = [
    'contract', 'invoke',
    '--id', contractId,
    '--source-account', sourceAccount,
    '--network', network,
    '--',
    functionName,
  ];
  for (const [name, value] of Object.entries(args)) {
    cliArgs.push(`--${name}`, String(value));
  }
  const command = `stellar ${cliArgs.join(' ')}`;
  const { exitCode, stdout, stderr, spawnError } = await runStellar(cliArgs);
  const combined = `${stdout}\n${stderr}`;
  const hashMatch = combined.match(/\b[0-9a-f]{64}\b/i);
  return {
    ok: exitCode === 0 && !spawnError,
    exitCode,
    txHash: exitCode === 0 && hashMatch ? hashMatch[0].toLowerCase() : null,
    stdout: stdout.trim(),
    stderr: (spawnError ? `${spawnError}\n` : '') + stderr.trim(),
    command,
  };
}

export function sourceAccount(deployments) {
  return (
    process.env.SCRUB_SOURCE_ACCOUNT ||
    deployments?.cli?.sourceAccount ||
    'scrub'
  );
}

/**
 * On-chain wasm hash of a contract instance (executable), via RPC
 * getLedgerEntries. Returns lowercase hex or null.
 *
 * Goes through rpcCall/fetchJson like every other verify read, so a
 * network outage throws NetworkUnreachableError and `scrub verify`
 * reports UNREACHABLE (exit 2), never FAIL. The SDK's own RPC client
 * bypassed that classification and surfaced raw transport errors.
 */
export async function contractWasmHash(contractId) {
  const sdk = await import('@stellar/stellar-sdk');
  const contract = new sdk.Contract(contractId);
  const key = sdk.xdr.LedgerKey.contractData(
    new sdk.xdr.LedgerKeyContractData({
      contract: contract.address().toScAddress(),
      key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: sdk.xdr.ContractDataDurability.persistent,
    }),
  );
  const result = await rpcCall('getLedgerEntries', { keys: [key.toXDR('base64')] });
  const entry = result?.entries?.[0];
  if (!entry?.xdr) return null;
  const data = sdk.xdr.LedgerEntryData.fromXdr(entry.xdr, 'base64');
  const obj = data.toXdrObject ? data.toXdrObject() : data;
  const wasmHash = obj?.contractData?.val?.instance?.executable?.wasmHash;
  return wasmHash ? Buffer.from(Object.values(wasmHash)).toString('hex') : null;
}
