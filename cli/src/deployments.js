// deployments.json is written by the contract/deployment side. This CLI
// only reads it. Absence is a normal state before deployment and must be
// reported as UNVERIFIED, never papered over with invented ids or hashes.
//
// Expected shape:
// {
//   "network": "testnet",
//   "contracts": { "router": "C...", "attestorRegistry": "C...",
//                  "quorum": "C...", "mockRails": "C..." },
//   "evmVault": "0x...",
//   "txs": { "attest": "hash", "route": "hash",
//            "cctpBurn": "hash", "cctpMint": "hash" },
//   "attacks": [{ "name": "...", "expected": "...",
//                 "result": "pass|fail", "detail": "..." }]
// }
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DEPLOYMENTS_PATH = join(CLI_DIR, '..', 'deployments.json');

/**
 * Returns { path, data } where data is null when the file is absent.
 * Throws only when the file exists but is not valid JSON.
 */
export function loadDeployments(path = process.env.SCRUB_DEPLOYMENTS || DEFAULT_DEPLOYMENTS_PATH) {
  if (!existsSync(path)) return { path, data: null };
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`deployments file ${path} exists but is not valid JSON: ${err.message}`);
  }
  return { path, data };
}

export function routerId(deployments) {
  const id = deployments?.contracts?.router;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function isDeployed(deployments) {
  return routerId(deployments) !== null;
}
