// ML-DSA-65 test key handling. TEST KEYS ONLY: these are generated locally
// for the hackathon demo, stored under cli/keys/ (gitignored), and must
// never hold real funds or be reused outside testnet demos.
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bytesToHex, hexToBytes } from './messages.js';

export const ML_DSA_65_LENGTHS = Object.freeze({
  publicKey: 1952,
  secretKey: 4032,
  signature: 3309,
});

export const ROLES = Object.freeze(['attestor', 'treasurer']);

const CLI_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const KEYS_DIR = join(CLI_DIR, 'keys');

export function defaultKeyPath(role) {
  return join(KEYS_DIR, `${role}.json`);
}

export function generateKeypair() {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  return { publicKey, secretKey };
}

/**
 * Sign with ML-DSA-65, empty FIPS 204 context string. The Soroban host
 * function env.crypto().ml_dsa_65_verify is assumed to verify with the
 * empty context as well; if the contract side finds otherwise, both sides
 * must change together (see cli/README.md, "Open ambiguities").
 */
export function signMessage(message, secretKey) {
  return ml_dsa65.sign(message, secretKey);
}

export function verifyMessage(signature, message, publicKey) {
  try {
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function writeKeypairFile(role, keypair, { force = false, path = defaultKeyPath(role) } = {}) {
  if (!ROLES.includes(role)) throw new Error(`role must be one of: ${ROLES.join(', ')}`);
  if (existsSync(path) && !force) {
    throw new Error(`${path} already exists; pass --force to overwrite the test key`);
  }
  mkdirSync(dirname(path), { recursive: true });
  const record = {
    warning: 'TEST KEY ONLY. Generated for Scrub testnet demo. Never use with real funds. Never commit this file.',
    role,
    algorithm: 'ML-DSA-65',
    publicKey: bytesToHex(keypair.publicKey),
    secretKey: bytesToHex(keypair.secretKey),
    publicKeyBytes: keypair.publicKey.length,
    secretKeyBytes: keypair.secretKey.length,
    signatureBytes: ML_DSA_65_LENGTHS.signature,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(path, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
  return { path, record };
}

export function readKeypairFile(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Error(
      `cannot read key file ${path} (${err.code ?? err.message}). ` +
        'Run `scrub keygen --role attestor|treasurer` first, or pass --key <path>.',
    );
  }
  const record = JSON.parse(raw);
  const publicKey = hexToBytes(record.publicKey, 'publicKey');
  const secretKey = hexToBytes(record.secretKey, 'secretKey');
  if (publicKey.length !== ML_DSA_65_LENGTHS.publicKey) {
    throw new Error(`${path}: publicKey is ${publicKey.length} bytes, expected ${ML_DSA_65_LENGTHS.publicKey} for ML-DSA-65`);
  }
  if (secretKey.length !== ML_DSA_65_LENGTHS.secretKey) {
    throw new Error(`${path}: secretKey is ${secretKey.length} bytes, expected ${ML_DSA_65_LENGTHS.secretKey} for ML-DSA-65`);
  }
  return { role: record.role, publicKey, secretKey, path };
}
