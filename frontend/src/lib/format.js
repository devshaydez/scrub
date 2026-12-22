export const UNAVAILABLE = 'Unavailable';
export const hasValue = (v) => v !== null && v !== undefined && v !== '';
export const orUnavailable = (v) => (hasValue(v) ? String(v) : UNAVAILABLE);
export const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
export const first = (v) => (Array.isArray(v) ? v[0] : v);

export function fmtUnits(raw, decimals = 6, trim = true) {
  if (!hasValue(raw)) return UNAVAILABLE;
  const s = String(raw).replace(/[^0-9-]/g, '');
  if (!s || s === '-') return UNAVAILABLE;
  const neg = s.startsWith('-');
  const digits = s.replace('-', '').padStart(decimals + 1, '0');
  let whole = digits.slice(0, digits.length - decimals) || '0';
  let frac = digits.slice(digits.length - decimals);
  if (trim) frac = frac.replace(/0+$/, '');
  whole = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + whole + (frac ? '.' + frac : '');
}

export const fmtUsdcNum = (raw, trim = true) => (hasValue(raw) ? fmtUnits(raw, 6, trim) : UNAVAILABLE);
export const fmtUsdc = (raw, trim = true) => (hasValue(raw) ? fmtUnits(raw, 6, trim) + ' USDC' : UNAVAILABLE);
export const fmtUsdcWhole = (raw) => (hasValue(raw) ? String(raw).replace(/[^0-9.]/g, '') + ' USDC' : UNAVAILABLE);
export const fmtInt = (n) => (hasValue(n) && Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : UNAVAILABLE);

export function fmtUsd1e7(raw, dp = 2) {
  if (!hasValue(raw) || !Number.isFinite(Number(raw))) return UNAVAILABLE;
  return '$' + (Number(raw) / 1e7).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function fmtPeg(raw) {
  if (!hasValue(raw) || !Number.isFinite(Number(raw))) return UNAVAILABLE;
  return (Number(raw) / 1e7).toFixed(6);
}

export function fmtPct(raw, dp = 3) {
  if (!hasValue(raw) || !Number.isFinite(Number(raw))) return UNAVAILABLE;
  return Number(raw).toFixed(dp) + '%';
}

export function fmtDate(iso) {
  if (!hasValue(iso)) return UNAVAILABLE;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC');
}

export function shortHash(h) {
  const s = String(h ?? '');
  if (!s) return UNAVAILABLE;
  if (s.startsWith('0x')) return s.length > 16 ? s.slice(0, 10) + '…' + s.slice(-4) : s;
  if (/^[0-9a-f]{64}$/i.test(s)) return s.slice(0, 8) + '…' + s.slice(-4);
  if (/^[A-Z2-7]{56}$/.test(s)) return s.slice(0, 6) + '…' + s.slice(-6);
  if (/^[0-9a-f]{100,}$/i.test(s)) return s.slice(0, 8) + '…' + s.slice(-4);
  return s.length > 22 ? s.slice(0, 10) + '…' + s.slice(-4) : s;
}

export function explorerTx(hash, ctx = '') {
  const h = String(hash ?? '');
  if (!h) return null;
  if (h.startsWith('0x')) {
    const c = String(ctx).toLowerCase();
    return c.includes('layerzero') || c.includes('arbitrum') || c.includes('arb')
      ? 'https://sepolia.arbiscan.io/tx/' + h
      : 'https://sepolia.basescan.org/tx/' + h;
  }
  if (/^[0-9a-f]{64}$/i.test(h)) return 'https://stellar.expert/explorer/testnet/tx/' + h;
  return null;
}

export function explorerAddr(addr, chain = '') {
  const a = String(addr ?? '');
  if (/^C[A-Z2-7]{55}$/.test(a)) return 'https://stellar.expert/explorer/testnet/contract/' + a;
  if (/^G[A-Z2-7]{55}$/.test(a)) return 'https://stellar.expert/explorer/testnet/account/' + a;
  if (a.startsWith('0x')) {
    const c = String(chain).toLowerCase();
    return c.includes('arb') ? 'https://sepolia.arbiscan.io/address/' + a : 'https://sepolia.basescan.org/address/' + a;
  }
  return null;
}
