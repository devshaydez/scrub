// Deterministic signed-message byte layouts for Scrub.
//
// These layouts are the contract between this CLI and the Soroban contracts.
// The contract side MUST reconstruct exactly these bytes before calling
// env.crypto().ml_dsa_65_verify, or every signature will fail (and, per
// Soroban host semantics, trap rather than return an error code).
// cli/README.md documents these layouts, but its "open ambiguities"
// section is stale: the empty FIPS 204 context and these layouts are
// confirmed against the contracts (contracts/common/src/lib.rs), which
// are authoritative if the README and this file ever disagree.
//
// All integers are big-endian. There is no length prefix and no padding
// except where stated (vault). Domain separators are raw UTF-8, no NUL.

import { createHash } from 'node:crypto';

export const REPORT_DOMAIN = 'SCRUB:REPORT:V2';
export const ROUTE_DOMAIN = 'SCRUB:ROUTE:V2';
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
export const networkIdBytes = (passphrase = TESTNET_PASSPHRASE) =>
  new Uint8Array(createHash('sha256').update(passphrase).digest());
function boundPrefix(domain, router, networkPassphrase) {
  if (typeof router !== 'string' || !/^[A-Z2-7]{56}$/.test(router)) {
    throw new Error('router: expected a 56-character Stellar contract address');
  }
  return [new TextEncoder().encode(domain), networkIdBytes(networkPassphrase),
    new TextEncoder().encode(router)];
}

// Circle CCTP domain ids. Stellar is domain 27; Base (and its Base Sepolia
// testnet) is domain 6.
export const CCTP_DOMAINS = Object.freeze({
  stellar: 27,
  'base-sepolia': 6,
  base: 6,
});

// Valuation price and route amount are scaled by 1e7, matching Stellar's
// 7-decimal USDC SAC. Note CCTP messages themselves use 6 decimals; the
// router contract is responsible for that conversion at burn time.
export const SCALE_1E7 = 10_000_000n;

const I128_MIN = -(2n ** 127n);
const I128_MAX = 2n ** 127n - 1n;
const U64_MAX = 2n ** 64n - 1n;
const U32_MAX = 2n ** 32n - 1n;

function toBigInt(value, field) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`${field}: number ${value} is not a safe integer; pass a string or bigint`);
    }
    return BigInt(value);
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new Error(`${field}: expected an integer, got ${JSON.stringify(value)}`);
}

export function u64be(value, field = 'u64') {
  const v = toBigInt(value, field);
  if (v < 0n || v > U64_MAX) throw new Error(`${field}: ${v} is outside u64 range`);
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, v, false);
  return out;
}

export function u32be(value, field = 'u32') {
  const v = toBigInt(value, field);
  if (v < 0n || v > U32_MAX) throw new Error(`${field}: ${v} is outside u32 range`);
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, Number(v), false);
  return out;
}

export function i128be(value, field = 'i128') {
  const v = toBigInt(value, field);
  if (v < I128_MIN || v > I128_MAX) throw new Error(`${field}: ${v} is outside i128 range`);
  const out = new Uint8Array(16);
  const view = new DataView(out.buffer);
  // Two's complement: store as unsigned modulo 2^128.
  const unsigned = v < 0n ? v + 2n ** 128n : v;
  view.setBigUint64(0, unsigned >> 64n, false);
  view.setBigUint64(8, unsigned & U64_MAX, false);
  return out;
}

export function hexToBytes(hex, field = 'hex') {
  if (typeof hex !== 'string') throw new Error(`${field}: expected a hex string`);
  const clean = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error(`${field}: not valid even-length hex: ${JSON.stringify(hex)}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fixedBytes(value, length, field) {
  const bytes = value instanceof Uint8Array ? value : hexToBytes(value, field);
  if (bytes.length !== length) {
    throw new Error(`${field}: expected ${length} bytes, got ${bytes.length}`);
  }
  return bytes;
}

/**
 * Parse a decimal string (e.g. "1.0000000", "10.5") into a 1e7-scaled bigint.
 * Rejects more than 7 fractional digits rather than silently rounding money.
 */
export function parseScaled1e7(value, field = 'amount') {
  if (typeof value === 'bigint') return value; // already scaled
  const s = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) throw new Error(`${field}: expected a decimal like "10.5", got ${JSON.stringify(value)}`);
  const [, sign, whole, frac = ''] = match;
  if (frac.length > 7) {
    throw new Error(`${field}: "${s}" has more than 7 decimal places; 1e7 scaling cannot represent it exactly`);
  }
  const scaled = BigInt(whole) * SCALE_1E7 + BigInt(frac.padEnd(7, '0') || '0');
  return sign === '-' ? -scaled : scaled;
}

export function formatScaled1e7(scaled) {
  const v = toBigInt(scaled, 'scaled');
  const sign = v < 0n ? '-' : '';
  const abs = v < 0n ? -v : v;
  const whole = abs / SCALE_1E7;
  const frac = (abs % SCALE_1E7).toString().padStart(7, '0');
  return `${sign}${whole}.${frac}`;
}

function concat(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * REPORT message (attestor signs this), bound to network and router:
 *   "SCRUB:REPORT:V2" || network_id 32B (SHA-256 of passphrase)
 *   || router strkey 56B || epoch u64 BE || valuation_price i128 BE
 *   || commitment 32B || attestor_id u32 BE || min_ratio_bps u32 BE
 *   || max_total_amount i128 BE (proved total cap for this attestation)
 * Total: 183 bytes.
 */
export function buildReportMessage({ router, networkPassphrase, epoch, valuationPriceScaled, commitment, attestorId, minRatioBps = 15000, maxTotalAmount }) {
  if (maxTotalAmount === undefined) throw new Error('max_total_amount is required');
  return concat([
    ...boundPrefix(REPORT_DOMAIN, router, networkPassphrase),
    u64be(epoch, 'epoch'),
    i128be(valuationPriceScaled, 'valuation_price'),
    fixedBytes(commitment, 32, 'commitment'),
    u32be(attestorId, 'attestor_id'),
    u32be(minRatioBps, 'min_ratio_bps'),
    i128be(maxTotalAmount, 'max_total_amount'),
  ]);
}

/**
 * EVM address (20 bytes) left-padded with 12 zero bytes to 32 bytes,
 * matching how CCTP encodes mintRecipient.
 */
export function padEvmAddress(vault) {
  const addr = fixedBytes(vault, 20, 'vault');
  const out = new Uint8Array(32);
  out.set(addr, 12);
  return out;
}

/**
 * ROUTE message (treasurer signs this), bound to network and router:
 *   "SCRUB:ROUTE:V2" || network_id 32B || router strkey 56B
 *   || amount i128 BE || dest_domain u32 BE || vault 32B padded
 *   || nonce u64 BE || expiry u64 BE || attestation_id 32B || rail u32 BE
 * Total: 206 bytes.
 */
export function buildRouteMessage({ router, networkPassphrase, amountScaled, destDomain, vault, nonce, expiry, attestationId, rail = 0 }) {
  return concat([
    ...boundPrefix(ROUTE_DOMAIN, router, networkPassphrase),
    i128be(amountScaled, 'amount'),
    u32be(destDomain, 'dest_domain'),
    padEvmAddress(vault),
    u64be(nonce, 'nonce'),
    u64be(expiry, 'expiry'),
    fixedBytes(attestationId, 32, 'attestation_id'),
    u32be(rail, 'rail'),
  ]);
}
