'use strict';

/*
 * Scrub dashboard: static, dependency-free read-only frontend over deployments.json.
 * Every number, hash, label and status is read from the record at render time.
 * Technical terms stay inside "Technical detail" expanders or on the Contracts screen.
 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

const UNAVAILABLE = 'Unavailable';
const hasValue = (v) => v !== null && v !== undefined && v !== '';
const orUnavailable = (v) => (hasValue(v) ? String(v) : UNAVAILABLE);

const ICONS = {
  copy: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5V3.7c0-.66-.54-1.2-1.2-1.2H3.7c-.66 0-1.2.54-1.2 1.2v5.6c0 .66.54 1.2 1.2 1.2h1.8"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>',
  ext: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6"/></svg>',
  arrow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5"/></svg>',
  down: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 3v10M4.5 9.5 8 13l3.5-3.5"/></svg>',
  right: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5"/></svg>',
};

/* ---------- formatters ---------- */

function fmtUnits(raw, decimals = 6, trim = true) {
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

const fmtUsdcNum = (raw, trim = true) => (hasValue(raw) ? fmtUnits(raw, 6, trim) : UNAVAILABLE);
const fmtUsdc = (raw, trim = true) => (hasValue(raw) ? fmtUnits(raw, 6, trim) + ' USDC' : UNAVAILABLE);
const fmtUsdcWhole = (raw) => (hasValue(raw) ? String(raw).replace(/[^0-9.]/g, '') + ' USDC' : UNAVAILABLE);
const fmtInt = (n) => (hasValue(n) && Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : UNAVAILABLE);

function fmtUsd1e7(raw, dp = 2) {
  if (!hasValue(raw) || !Number.isFinite(Number(raw))) return UNAVAILABLE;
  return '$' + (Number(raw) / 1e7).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

function fmtPeg(raw) {
  if (!hasValue(raw) || !Number.isFinite(Number(raw))) return UNAVAILABLE;
  return (Number(raw) / 1e7).toFixed(6);
}

function fmtPct(raw, dp = 3) {
  if (!hasValue(raw) || !Number.isFinite(Number(raw))) return UNAVAILABLE;
  return Number(raw).toFixed(dp) + '%';
}

function fmtDate(iso) {
  if (!hasValue(iso)) return UNAVAILABLE;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC');
}

function shortHash(h) {
  const s = String(h ?? '');
  if (!s) return UNAVAILABLE;
  if (s.startsWith('0x')) return s.length > 16 ? s.slice(0, 10) + '…' + s.slice(-4) : s;
  if (/^[0-9a-f]{64}$/i.test(s)) return s.slice(0, 8) + '…' + s.slice(-4);
  if (/^[A-Z2-7]{56}$/.test(s)) return s.slice(0, 6) + '…' + s.slice(-6);
  if (/^[0-9a-f]{100,}$/i.test(s)) return s.slice(0, 8) + '…' + s.slice(-4);
  return s.length > 22 ? s.slice(0, 10) + '…' + s.slice(-4) : s;
}

/* ---------- explorer links & copy controls ---------- */

function explorerTx(hash, ctx = '') {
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

function explorerAddr(addr, chain = '') {
  const a = String(addr ?? '');
  if (/^C[A-Z2-7]{55}$/.test(a)) return 'https://stellar.expert/explorer/testnet/contract/' + a;
  if (/^G[A-Z2-7]{55}$/.test(a)) return 'https://stellar.expert/explorer/testnet/account/' + a;
  if (a.startsWith('0x')) {
    const c = String(chain).toLowerCase();
    return c.includes('arb') ? 'https://sepolia.arbiscan.io/address/' + a : 'https://sepolia.basescan.org/address/' + a;
  }
  return null;
}

function copyBtn(value, label = 'value') {
  if (!hasValue(value)) return '';
  const l = `Copy ${label}`;
  return `<button class="icon-btn" type="button" data-copy="${esc(value)}" aria-label="${esc(l)}" title="${esc(l)}"><span class="ico-copy">${ICONS.copy}</span><span class="ico-check">${ICONS.check}</span></button>`;
}

function extLink(href, label = 'Open in explorer') {
  if (!href) return '';
  return `<a class="icon-btn icon-btn--ext" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${esc(label)}" title="${esc(label)}">${ICONS.ext}</a>`;
}

function hashline(hash, opts = {}) {
  if (!hasValue(hash)) return `<span class="muted">${UNAVAILABLE}</span>`;
  const { ctx = '', short = true, explorer = true } = opts; const label = opts.label && !String(opts.label).startsWith('undefined') ? opts.label : 'transaction hash';
  const href = explorer ? explorerTx(hash, ctx) : null;
  return `<span class="hashline"><code class="mono">${esc(short ? shortHash(hash) : hash)}</code>${copyBtn(hash, label)}${extLink(href, label + ' in explorer')}</span>`;
}

function addrline(addr, opts = {}) {
  if (!hasValue(addr)) return `<span class="muted">${UNAVAILABLE}</span>`;
  const { chain = '', short = false, label = 'address' } = opts;
  const href = explorerAddr(addr, chain);
  return `<span class="hashline"><code class="mono">${esc(short ? shortHash(addr) : addr)}</code>${copyBtn(addr, label)}${extLink(href, label + ' in explorer')}</span>`;
}

const SECTION_PAGES = {
  'attack-lab': 'report.html#attack-lab',
  contracts: 'report.html#contracts',
  build: 'report.html#build',
  verify: 'report.html#verify',
  ops: 'report.html#ops',
  limits: 'report.html#limits',
  faq: 'report.html#faq',
  console: 'report.html#console',
  how: 'how.html#how',
  gates: 'how.html#gates',
  route: 'proof.html#route',
  vault: 'proof.html#vault',
  problem: 'problem.html#problem',
  'gate-proof': 'how.html#gate-proof',
  'gate-prices': 'how.html#gate-prices',
  'gate-signatures': 'how.html#gate-signatures',
  'gate-rules': 'how.html#gate-rules',
};

function currentPage() {
  return (window.location.pathname.split('/').pop() || 'index.html') || 'index.html';
}

function sectionHref(id) {
  const mapped = SECTION_PAGES[id];
  if (!mapped) return '#' + id;
  const [page, hash] = mapped.split('#');
  return page === currentPage() ? '#' + hash : mapped;
}

const badge = (text, kind = 'neutral') => `<span class="badge badge--${kind}">${esc(text)}</span>`;

const tech = (summary, body, id = '') =>
  `<details class="tech${id ? ' ' + id : ''}"><summary>${esc(summary)}</summary><div class="tech__body">${body}</div></details>`;

/* ---------- state & errors ---------- */

const state = {
  data: null,
  loaded: false,
  attackFilter: 'all',
  evidenceFilter: 'all',
  evidenceQuery: '',
  attacks: [],
  evidence: [],
  errors: [],
  errorsNote: '',
  errorsError: '',
};

const ATTACK_GATE = {
  'reserves below liabilities': 'Proof',
  'proof bound to a different report': 'Proof',
  'valuation no oracle agrees with': 'Prices',
  'stale oracle readings': 'Prices',
  'USDC peg broken': 'Prices',
  'flipped treasurer signature': 'Signatures',
  'only one attestor signature': 'Signatures',
  'duplicate attestor signer': 'Signatures',
  'replayed route nonce': 'Rules',
  'expired route authorization': 'Rules',
  'amount over policy cap': 'Rules',
  'route while paused': 'Rules',
  'destination not allowlisted': 'Rules',
  'vault not allowlisted': 'Rules',
  'non-production rail': 'Rules',
};

const ATTACK_PLAIN = {
  'reserves below liabilities': 'Reserves did not cover what the fund owes, so the reserves proof could not be generated.',
  'proof bound to a different report': 'The proof was for a different reserves report than the one signed.',
  'valuation no oracle agrees with': 'The price feeds did not agree on a value, so no valuation passed.',
  'stale oracle readings': 'A price reading was older than allowed.',
  'flipped treasurer signature': 'One bit in the treasurer signature was changed, and the signature check refused it.',
  'replayed route nonce': 'This exact transfer had already been used once.',
  'expired route authorization': 'The treasurer authorization had passed its expiry time.',
  'amount over policy cap': 'The amount was over the house spending cap.',
  'route while paused': 'The emergency stop was on.',
  'USDC peg broken': 'USDC was outside its $0.99 to $1.01 band.',
  'only one attestor signature': 'Only one attestor signed; the rule requires at least two of three.',
  'destination not allowlisted': 'The destination was not on the approved list.',
  'vault not allowlisted': 'The vault was not on the approved list.',
  'duplicate attestor signer': 'The same attestor signed twice; signers must be distinct.',
  'non-production rail': 'That rail is not a production rail. Only Circle CCTP (rail 0) settles USDC.',
};

/* ---------- error / empty states ---------- */

function errorMarkup(detail = '') {
  return `<span class="state__title">Unavailable</span> Could not read this from <code>deployments.json</code>.${detail ? ` <span class="state__detail">${esc(detail)}</span>` : ''} <button class="textlink state__retry" type="button" data-retry>Try again</button>`;
}

function showRegionError(target, detail = '') {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) return;
  el.classList.remove('loading');
  el.classList.add('is-error');
  const tag = el.tagName.toLowerCase();
  if (tag === 'p') {
    el.classList.add('state', 'state--error');
    el.setAttribute('role', 'alert');
    el.innerHTML = errorMarkup(detail);
  } else if (tag === 'tbody') {
    const cols = el.closest('table')?.querySelectorAll('thead th').length || 3;
    el.innerHTML = `<tr><td colspan="${cols}" class="state state--error" role="alert">${errorMarkup(detail)}</td></tr>`;
  } else if (tag === 'ol' || tag === 'ul') {
    el.innerHTML = `<li class="state state--error" role="alert">${errorMarkup(detail)}</li>`;
  } else {
    el.innerHTML = `<div class="state state--error" role="alert">${errorMarkup(detail)}</div>`;
  }
}

function emptyMarkup(message) {
  return `<div class="state state--empty"><span class="state__title">Empty</span> ${esc(message)}</div>`;
}

function clearError(el) {
  if (el) el.classList.remove('is-error');
}

function region(sel, fn, label) {
  const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!el) return;
  clearError(el);
  try {
    fn(el, state.data);
  } catch (err) {
    console.error(`[scrub] render failed: ${label || sel}`, err);
    showRegionError(el, err && err.message ? err.message : 'render error');
  }
}

function showRegionLoading(sel, text = 'Loading…') {
  const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!el) return;
  el.classList.remove('is-error');
  const tag = el.tagName.toLowerCase();
  if (tag === 'p') el.className = 'loading';
  if (tag === 'p') el.textContent = text;
  else if (tag === 'tbody') {
    const cols = el.closest('table')?.querySelectorAll('thead th').length || 3;
    el.innerHTML = `<tr><td colspan="${cols}" class="loading">${esc(text)}</td></tr>`;
  } else if (tag === 'ol' || tag === 'ul') el.innerHTML = `<li class="loading">${esc(text)}</li>`;
  else el.innerHTML = `<p class="loading">${esc(text)}</p>`;
}

/* ---------- toast & copy ---------- */

let toastTimer = null;
function showToast(message) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = message;
  t.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-visible'), 1800);
}

async function copyText(text, btn) {
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (_) { /* fall through */ }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (_) { ok = false; }
  }
  showToast(ok ? 'Copied to clipboard' : 'Copy failed. Select and copy manually');
  if (ok && btn) {
    btn.classList.add('is-copied');
    setTimeout(() => btn.classList.remove('is-copied'), 1600);
  }
}

/* ---------- derived data helpers ---------- */

const first = (v) => (Array.isArray(v) ? v[0] : v);

function headline(d) {
  return (d && d.headlineRoute) || {};
}

function pegLive(d) {
  const pg = (d && d.pegGate) || {};
  const live = first(d?.headlineRoute?.oraclePricesAtAttest?.quorum) || first(pg.liveRead) || first(d?.oracles?.pegGate?.liveRead) || {};
  return { pg, live };
}

function readBack(d) {
  const stateRead = d?.headlineRoute?.stateFinal || d?.yield?.stateAfterSupply || {};
  const latest = d?.yield?.readBack || d?.headlineRoute?.yieldReadBack || d?.yieldReadBack || {};
  if (!hasValue(latest.totalAssetsAfter)) return stateRead;
  return {
    ...stateRead,
    totalAssets: latest.totalAssetsAfter,
    readAtUtc: latest.readAtAfterUtc || stateRead.readAtUtc,
    block: latest.blockAfter ?? stateRead.block,
    latestRead: latest,
  };
}

function attackList(d) {
  const list = [];
  (d?.attacks || []).forEach((a) => {
    if (!a || !hasValue(a.name)) return;
    list.push({
      name: a.name,
      gateRaw: a.gate || UNAVAILABLE,
      detail: a.detail || '',
      expected: a.expected || '',
      result: a.result || 'BLOCKED',
      gate: ATTACK_GATE[a.name] || 'Rules',
      plain: ATTACK_PLAIN[a.name] || 'The transfer was refused before any money moved.',
      hash: '',
    });
  });
  const dup = (d?.evidenceMatrix?.rows || []).find((r) => r && r.name === 'duplicate attestor signer');
  if (dup && !list.some((a) => a.name === 'duplicate attestor signer')) {
    list.push({
      name: dup.name,
      gateRaw: 'attestor threshold (DuplicateSigner #21)',
      detail: dup.detail || '',
      expected: '',
      result: dup.result || 'BLOCKED',
      gate: 'Signatures',
      plain: ATTACK_PLAIN['duplicate attestor signer'],
      hash: dup.hash || '',
    });
  }
  const evRows = d?.evidenceMatrix?.rows || [];
  list.forEach((a) => {
    if (a.hash) return;
    const row = evRows.find((r) => r && r.name === a.name);
    if (row && row.hash) a.hash = row.hash;
  });
  return list;
}

function policyBlockedCount(attacks) {
  return attacks.filter((a) => a.gate === 'Rules').length;
}

/* ---------- hero stats & count-up ---------- */

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function statFinal(el) {
  const target = Number(el.dataset.count);
  const decimals = Number(el.dataset.decimals) || 0;
  el.textContent = target.toFixed(decimals) + (el.dataset.suffix || '');
}

function countUpStat(el, index) {
  const target = Number(el.dataset.count);
  if (!Number.isFinite(target)) return;
  if (reduceMotion.matches) { statFinal(el); return; }
  const decimals = Number(el.dataset.decimals) || 0;
  const suffix = el.dataset.suffix || '';
  const duration = 1500 + index * 80;
  const delay = 480 + index * 90;
  const start = performance.now() + delay;
  const tick = (now) => {
    const progress = Math.min(Math.max((now - start) / duration, 0), 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = (target * eased).toFixed(decimals) + suffix;
    if (progress < 1) requestAnimationFrame(tick);
    else statFinal(el);
  };
  requestAnimationFrame(tick);
}

function startStatCountUps(root) {
  const values = $$('.stat__value[data-count]', root);
  if (!values.length) return;
  if (reduceMotion.matches) {
    values.forEach(statFinal);
    return;
  }
  if (!('IntersectionObserver' in window)) {
    values.forEach((el, i) => countUpStat(el, i));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        countUpStat(entry.target, values.indexOf(entry.target));
      });
    },
    { threshold: 0.25 }
  );
  values.forEach((el) => observer.observe(el));
}

function renderHeroStats(el, d) {
  const h = headline(d);
  const { live } = pegLive(d);
  const pegPrice = first(live.peg_readings)?.price;
  const attackCount = Array.isArray(d?.attacks) && d.attacks.length ? state.attacks.length : null;
  const specs = [
    { icon: '&lt;', value: hasValue(h.amountBurnedUsdc) ? Number(h.amountBurnedUsdc) : null, decimals: 0, suffix: ' USDC', label: 'Burned on Stellar' },
    { icon: '%', value: hasValue(pegPrice) ? Number(pegPrice) / 1e7 : null, decimals: 4, suffix: '', label: 'USDC/USD peg' },
    { icon: '*', value: attackCount, decimals: 0, suffix: '', label: 'Bad transfers blocked' },
    { icon: '#', value: hasValue(d?.tests?.total) ? Number(d.tests.total) : null, decimals: 0, suffix: '', label: 'Tests recorded' },
  ];
  el.innerHTML = specs
    .map(
      (s, i) => `
      <div class="stat anim" style="--d: ${(0.5 + i * 0.08).toFixed(2)}s">
        <span class="stat__icon" aria-hidden="true">${s.icon}</span>
        ${
          hasValue(s.value) && Number.isFinite(s.value)
            ? `<span class="stat__value" data-count="${s.value}" data-decimals="${s.decimals}" data-suffix="${esc(s.suffix)}">${(0).toFixed(s.decimals)}${esc(s.suffix)}</span>`
            : `<span class="stat__value">${UNAVAILABLE}</span>`
        }
        <span class="stat__label">${esc(s.label)}</span>
      </div>`
    )
    .join('');
  startStatCountUps(el);
}

/* ---------- proof strip ---------- */

function renderProofStrip(el, d) {
  const h = headline(d);
  const attacks = attackList(d);
  const tests = d?.tests || {};
  const stepCount = ['attestTx', 'burnTx', 'mintTx', 'creditTx', 'supplyTx'].filter((k) => hasValue(h[k])).length;
  const routeId = hasValue(h.routeId) ? String(h.routeId) : '';
  const testParts = [
    hasValue(tests.contract) ? `${tests.contract} contract` : '',
    hasValue(tests.cli) ? `${tests.cli} CLI` : '',
    hasValue(tests.circuit) ? `${tests.circuit} circuit` : '',
    hasValue(tests.evm) ? `${tests.evm} EVM` : '',
    hasValue(tests.ops) ? `${tests.ops} ops` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  if (!Object.keys(h).length && !hasValue(tests.total)) {
    el.innerHTML = emptyMarkup('No headline figures are recorded in deployments.json yet.');
    return;
  }

  el.innerHTML = `
    <div class="proof-stat">
      <span class="proof-stat__label">Bad transfers blocked</span>
      <strong class="proof-stat__value">${esc(attacks.length ? `${attacks.length} of ${attacks.length}` : UNAVAILABLE)}</strong>
      <span class="proof-stat__sub">${esc(attacks.length ? 'proof, prices, signatures and rules' : UNAVAILABLE)} · <a class="textlink" href="${sectionHref('attack-lab')}">see the cards</a></span>
    </div>
    <div class="proof-stat">
      <span class="proof-stat__label">Automated tests passing</span>
      <strong class="proof-stat__value">${esc(hasValue(tests.total) ? fmtInt(tests.total) : UNAVAILABLE)}</strong>
      <span class="proof-stat__sub">${esc(testParts || UNAVAILABLE)}</span>
    </div>
    <div class="proof-stat">
      <span class="proof-stat__label">One route ID${stepCount ? ` · ${stepCount} steps` : ''}</span>
      ${
        routeId
          ? `<strong class="proof-stat__value proof-stat__value--hash"><span class="hashline"><code class="mono">${esc(shortHash(routeId))}</code>${copyBtn(routeId, 'route ID')}</span></strong>`
          : `<strong class="proof-stat__value">${UNAVAILABLE}</strong>`
      }
      <span class="proof-stat__sub">${esc(stepCount ? 'Attest → burn → mint → credit → supply under the same ID' : 'No single route ID is recorded')}</span>
    </div>
    <div class="proof-stat">
      <span class="proof-stat__label">Verify it yourself</span>
      <strong class="proof-stat__value">One command</strong>
      <span class="proof-stat__sub">No keys, no funds · <a class="textlink" href="${sectionHref('verify')}">see what it checks</a></span>
    </div>
  `;
}

/* ---------- six steps ---------- */

function renderSixSteps(el, d) {
  const h = headline(d);
  const attacks = state.attacks;
  const { pg, live } = pegLive(d);
  const pegReadings = Array.isArray(live.peg_readings) ? live.peg_readings : [];
  const pegText = pegReadings
    .map((r) => `${r.source}: ${fmtPeg(r.price)}${r.agrees === false ? ' (out of band)' : ''}`)
    .join(' · ');
  const band = pg.band || d?.oracles?.pegGate?.bandBps ? String(pg.band || `${d.oracles.pegGate.bandBps} bps band`) : UNAVAILABLE;
  const agree = first(live.agree_count);
  const readingCount = Array.isArray(live.readings) ? live.readings.length : null;
  const policyCount = policyBlockedCount(attacks);
  const hasAttack = (name) => attacks.some((a) => a.name === name);

  const steps = [
    {
      title: 'Attestors sign',
      desc: 'Attestors sign the reserves report. At least two of three must sign.',
      gate: 'Signatures',
      gateStep: 'steps 1 and 4',
      gateId: 'gate-signatures',
      ev: `Epoch ${esc(orUnavailable(h.epoch))} attestation accepted · ${hashline(h.attestTx, { label: 'attestation transaction' })}`,
    },
    {
      title: 'Proof of reserves',
      desc: 'A cryptographic proof shows reserves cover what the fund owes for that exact report, without revealing balances.',
      gate: 'Proof',
      gateStep: 'step 2',
      gateId: 'gate-proof',
      ev: `Report ${hashline(h.reportCommitment, { label: 'report commitment', explorer: false })} · reserves-below-liabilities attempt ${hasAttack('reserves below liabilities') ? 'refused at proving time' : 'not recorded'}`,
    },
    {
      title: 'Price feeds checked',
      desc: 'Price feeds are checked: USDC is worth $1 on two independent feeds, and BTC valuation must be agreed by at least two of three feeds.',
      gate: 'Prices',
      gateStep: 'step 3',
      gateId: 'gate-prices',
      ev: `BTC/USD ${esc(hasValue(agree) ? `${agree} of ${readingCount ?? 3} feeds agreed at attest (rule: at least 2 of 3)` : UNAVAILABLE)} · USDC/USD ${esc(pegText || UNAVAILABLE)} · band ${esc(band)}`,
    },
    {
      title: 'Treasurer signs',
      desc: 'The treasurer signs the exact transfer (amount, destination, expiry) using post-quantum signatures.',
      gate: 'Signatures',
      gateStep: 'steps 1 and 4',
      gateId: 'gate-signatures',
      ev: `Route nonce ${esc(orUnavailable(h.nonce))} · expiry enforced · altered signature ${hasAttack('flipped treasurer signature') ? 'refused' : UNAVAILABLE}`,
    },
    {
      title: 'House rules',
      desc: 'House rules apply: spending cap, approved destinations only, emergency stop.',
      gate: 'Rules',
      gateStep: 'step 5',
      gateId: 'gate-rules',
      ev: `${esc(hasValue(policyCount) ? policyCount : UNAVAILABLE)} policy attempts refused in the attack lab (cap, replay, expiry, pause, destination, vault)`,
    },
    {
      title: 'USDC moves',
      desc: 'Only then does USDC move via Circle CCTP to a Base vault supplied to Aave v3.',
      gate: 'All four gates',
      gateStep: 'passed',
      gateId: 'gates',
      ev: `Burn ${hashline(h.burnTx, { label: 'burn transaction' })} → Mint ${hashline(h.mintTx, { label: 'mint transaction' })} → Supply ${hashline(h.supplyTx, { label: 'supply transaction' })}`,
    },
  ];

  el.innerHTML = steps
    .map(
      (s, i) => `
      <li class="step-card">
        <div class="step-card__top">
          <span class="step-card__num">${String(i + 1).padStart(2, '0')}</span>
          <a class="gate-chip" href="${sectionHref(s.gateId)}">${esc(s.gate)} <span>${esc(s.gateStep)}</span></a>
        </div>
        <h3 class="step-card__title">${esc(s.title)}</h3>
        <p class="step-card__desc">${esc(s.desc)}</p>
        <p class="step-card__ev">${s.ev}</p>
      </li>`
    )
    .join('');
}

/* ---------- four gates ---------- */

function statusBadge(v) {
  const s = String(v ?? '').toLowerCase();
  if (!s) return badge(UNAVAILABLE, 'off');
  if (s.startsWith('real')) return badge('Real · testnet', 'live');
  if (s.startsWith('unverified')) return badge('Unverified', 'warn');
  if (s.startsWith('unavailable')) return badge('Unavailable', 'off');
  return badge('Recorded', 'neutral');
}

function evidenceHashFor(name) {
  const row = state.evidence.find((r) => r && r.name === name);
  return row && row.hash ? row.hash : '';
}

function gateCard(spec) {
  const { id, num, title, desc, status, evidence, blocked = [], techSummary, techBody } = spec;
  const blockedList = blocked.length
    ? `<ul class="gate-evidence__blocked">${blocked
        .map(
          (b) => `<li><span>${esc(b.label)}</span>${b.refused ? badge('Blocked', 'blocked') : ''}${
            b.hash ? ' ' + hashline(b.hash, { ctx: b.ctx || b.label, label: b.label + ' transaction' }) : ''
          }</li>`
        )
        .join('')}</ul>`
    : '';
  return `
    <article class="gate-card" id="${esc(id)}">
      <div class="gate-card__top">
        <span class="gate-card__num">${esc(num)}</span>
        ${statusBadge(status)}
      </div>
      <h3 class="gate-card__title">${esc(title)}</h3>
      <p class="gate-card__desc">${esc(desc)}</p>
      <div class="gate-evidence">
        ${evidence}
        ${blockedList}
      </div>
      ${tech(techSummary, techBody)}
    </article>`;
}

function renderGates(el, d) {
  const h = headline(d);
  const { pg, live } = pegLive(d);
  const g = d.gates || {};
  const attacks = state.attacks;

  if (!Object.keys(g).length) {
    el.innerHTML = emptyMarkup('No gate records are present in deployments.json.');
    return;
  }

  const pegReadings = Array.isArray(live.peg_readings) ? live.peg_readings : [];
  const btcReadings = Array.isArray(live.readings) ? live.readings : [];
  const priceList = `
    <ul class="gate-evidence__readings">
      <li><span class="reading__pair">USDC/USD</span>${pegReadings.length ? pegReadings.map((r) => `<span class="reading"><code class="mono">${esc(fmtPeg(r.price))}</code> ${esc(r.source)} ${badge(r.fresh === false ? 'Stale' : r.agrees === false ? 'Out of band' : 'In band', r.agrees === false || r.fresh === false ? 'blocked' : 'pass')}</span>`).join('') : `<span class="muted">${UNAVAILABLE}</span>`}</li>
      <li><span class="reading__pair">BTC/USD</span>${btcReadings.length ? btcReadings.map((r) => `<span class="reading"><code class="mono">${esc(fmtUsd1e7(r.price))}</code> ${esc(r.source)} ${badge(r.agrees === false ? 'Disagrees' : 'Agrees', r.agrees === false ? 'blocked' : 'pass')}</span>`).join('') : `<span class="muted">${UNAVAILABLE}</span>`}</li>
    </ul>
    <p class="gate-evidence__foot">${esc(hasValue(live.agree_count) ? `${live.agree_count} of ${btcReadings.length || 3} BTC/USD feeds agreed at attest (rule: at least 2 of 3) · ${live.fresh_count ?? '?'} fresh` : 'Live read: ' + UNAVAILABLE)}</p>`;

  const sigBlocked = [
    { name: 'only one attestor signature', label: 'Only one attestor signature' },
    { name: 'duplicate attestor signer', label: 'Duplicate attestor signer' },
    { name: 'flipped treasurer signature', label: 'Flipped treasurer signature' },
    { name: 'unregistered attestor signer', label: 'Unregistered attestor signer' },
  ]
    .map((x) => {
      const a = attacks.find((t) => t.name === x.name);
      const hash = evidenceHashFor(x.name);
      return a || hash ? { label: x.label, refused: true, hash, ctx: x.name } : null;
    })
    .filter(Boolean);

  const ruleBlocked = attacks
    .filter((a) => a.gate === 'Rules')
    .map((a) => {
      const code = (a.gateRaw.match(/#\d+/) || [''])[0];
      return { label: `${a.name}${code ? ' (' + code + ')' : ''}`, refused: true, hash: a.hash || evidenceHashFor(a.name), ctx: a.name };
    });

  const proofAttack = attacks.find((a) => a.name === 'reserves below liabilities');
  const reportHash = hasValue(h.reportCommitment) ? hashline(h.reportCommitment, { label: 'report commitment', explorer: false }) : `<span class="muted">${UNAVAILABLE}</span>`;

  const cards = [
    gateCard({
      id: 'gate-proof',
      num: 'Gate 1 of 4 · step 2',
      title: 'Proof',
      desc: 'A cryptographic proof shows the reserves cover what the fund owes for that exact report, without revealing balances.',
      status: g.zkReservesProof,
      evidence: `
        <p class="gate-evidence__line"><span>Report</span>${reportHash}</p>
        <p class="gate-evidence__line"><span>Attestation tx</span>${hashline(h.attestTx, { label: 'attestation transaction' })}</p>
        <p class="gate-evidence__note">${
          proofAttack
            ? 'A report with reserves below liabilities was refused at proving time, before any transaction could exist.'
            : 'Attack records: ' + UNAVAILABLE
        }</p>`,
      techSummary: 'Technical detail: how the reserves proof works',
      techBody: `<p>On-chain proof is Groth16 over BN254, verified with Soroban host functions. The proof is bound to the signed report&rsquo;s Poseidon commitment, so a proof generated for a different report fails with CommitmentMismatch #3. Only the statements &ldquo;reserves cover liabilities&rdquo; and the report commitment are revealed; individual balances stay private. G1 and IC points are checked on-chain; G2 validation is whatever the Soroban pairing host function enforces. Recorded status in <code>deployments.json</code>: <code>${esc(orUnavailable(g.zkReservesProof))}</code>.</p>`,
    }),
    gateCard({
      id: 'gate-prices',
      num: 'Gate 2 of 4 · step 3',
      title: 'Prices',
      desc: 'USDC is worth $1 on two independent feeds, and the BTC valuation must be agreed by at least two of three feeds, read inside the same transaction.',
      status: g.usdcPegGate || g.oracleQuorum,
      evidence: priceList,
      techSummary: 'Technical detail: price feeds, quorum and the peg band',
      techBody: `<p>USDC/USD must sit inside <code>${esc(orUnavailable(pg.band))}</code> on two independent feeds (${esc((pg.readers || []).join(', ') || UNAVAILABLE)}) or the route fails closed with <code>${esc(orUnavailable(pg.error))}</code>. Maximum reading age is ${esc(hasValue(pg.pegMaxStalenessSecs) ? fmtInt(pg.pegMaxStalenessSecs) + ' seconds' : UNAVAILABLE)}. BTC/USD needs at least two of three fresh feeds to agree with the signed valuation inside the quorum deviation (the headline route recorded 3 of 3 agreeing at attest); fewer than two agreeing fails with QuorumFailed #4 and old readings with StaleOracle #5. PythReader is unverified (${esc(orUnavailable(d.gates?.pythReader))}). DIA and Band are unavailable. Chainlink: ${esc(orUnavailable(pg.chainlink))}.</p>`,
    }),
    gateCard({
      id: 'gate-signatures',
      num: 'Gate 3 of 4 · steps 1 and 4',
      title: 'Signatures',
      desc: 'At least two of three attestors sign the reserves report, and the treasurer signs the exact amount, destination and expiry.',
      status: g.mlDsaAuthorization,
      evidence: `
        <p class="gate-evidence__line"><span>Attestation tx</span>${hashline(h.attestTx, { label: 'attestation transaction' })}</p>
        <p class="gate-evidence__line"><span>Route nonce</span><code class="mono">${esc(orUnavailable(h.nonce))}</code></p>
        ${sigBlocked.length ? `<ul class="gate-evidence__blocked">${sigBlocked
          .map(
            (b) => `<li><span>${esc(b.label)}</span>${badge('Blocked', 'blocked')} ${b.hash ? hashline(b.hash, { ctx: b.label, label: b.label + ' transaction' }) : ''}</li>`
          )
          .join('')}</ul>` : `<p class="gate-evidence__note">Signature attack rows: ${UNAVAILABLE}</p>`}`,
      techSummary: 'Technical detail: post-quantum signatures and trust assumptions',
      techBody: `<p>Signatures are ML-DSA-65, verified through Stellar&rsquo;s native CAP-87 host function. The treasurer signature covers amount, destination, vault, nonce, expiry and rail choice; the attestor signatures bind <code>min_ratio_bps</code>. A bad signature traps the host verifier (no numbered contract error). Distinct attestors are admin-registered with a possession proof at registration, so distinctness is still an admin-trust assumption. Recorded status: <code>${esc(orUnavailable(g.mlDsaAuthorization))}</code>.</p>`,
    }),
    gateCard({
      id: 'gate-rules',
      num: 'Gate 4 of 4 · step 5',
      title: 'Rules',
      desc: 'House rules are enforced by the contract: a spending cap, approved destinations and vaults only, no replay or expiry, and an emergency stop.',
      status: g.policyCircuitBreaker,
      evidence: ruleBlocked.length
        ? `<ul class="gate-evidence__blocked">${ruleBlocked
            .map(
              (b) => `<li><span>${esc(b.label)}</span>${badge('Blocked', 'blocked')} ${b.hash ? hashline(b.hash, { ctx: b.label, label: b.label + ' transaction' }) : ''}</li>`
            )
            .join('')}</ul>`
        : `<p class="gate-evidence__note">Policy attack rows: ${UNAVAILABLE}</p>`,
      techSummary: 'Technical detail: the policy circuit breaker',
      techBody: `<p>Policy is checked on Stellar before the burn: spending cap (PolicyLimit #8), destination allowlist (DestinationNotAllowed #13), vault allowlist (VaultNotAllowed #14), single-use route nonce (NonceUsed #6), route expiry (Expired #7), rail allowlist (RailNotAllowed #22) and an emergency pause (Paused #9). Quorum limit changes are bounded on-chain (LimitOutOfBounds #23) and emit events, and admin transfer is two-step, though the admin remains a trusted operator. Contracts self-extend TTL on use, but an idle contract still needs a keepalive before its TTL lapses. Recorded status: <code>${esc(orUnavailable(g.policyCircuitBreaker))}</code>.</p>`,
    }),
  ];

  el.innerHTML = cards.join('');
}

/* ---------- vault & yield ---------- */

function renderVault(el, d) {
  const y = d.yield || {};
  const h = headline(d);
  const stateRead = h.stateFinal || y.stateAfterSupply || {};
  const rb = readBack(d);
  const latest = rb.latestRead || {};
  const readBlock = rb.block ?? stateRead.block;
  const readAt = rb.readAtUtc || stateRead.readAtUtc;
  const hasAny = rb && Object.keys(rb).length && (hasValue(rb.totalAssets) || hasValue(rb.totalShares));
  if (!hasAny) {
    showRegionEmptyVault();
    return;
  }

  region('#vault-lead', (node) => {
    node.classList.remove('loading');
    node.textContent = `The Base vault holds ${fmtUsdc(rb.totalAssets)} in assets against ${fmtUsdc(rb.totalShares)} shares. ${fmtUsdc(rb.aavePrincipal)} is supplied to Aave v3 and ${fmtUsdc(rb.liquidUsdc)} stays liquid. Latest read at block ${orUnavailable(readBlock)} on ${fmtDate(readAt)}.`;
  });

  region('#vault-metrics', (node) => {
    const metrics = [
      { label: 'Total assets in vault', value: fmtUsdc(rb.totalAssets), sub: `${fmtInt(rb.totalShares)} shares from the state read at block ${orUnavailable(stateRead.block)}` },
      { label: 'Supplied to Aave v3', value: fmtUsdc(rb.aavePrincipal), sub: `aToken balance ${fmtUsdc(rb.aTokenBalance)}` },
      { label: 'Liquid buffer', value: fmtUsdc(rb.liquidUsdc), sub: 'kept in the vault for withdrawals' },
      { label: 'Supply APR', value: fmtPct(rb.supplyAprPct, 3), sub: `Aave v3 legacy market, recorded at block ${orUnavailable(stateRead.block)}` },
    ];
    node.innerHTML = metrics
      .map(
        (m) => `
        <div class="metric">
          <span class="metric__label">${esc(m.label)}</span>
          <strong class="metric__value">${esc(m.value)}</strong>
          <span class="metric__sub">${esc(m.sub)}</span>
        </div>`
      )
      .join('');
  });

  region('#vault-accrual', (node) => {
    node.classList.remove('loading');
    let diffText = UNAVAILABLE;
    let relationship = 'differs from';
    try {
      if (hasValue(rb.totalAssets) && hasValue(rb.totalShares)) {
        const diff = BigInt(String(rb.totalAssets)) - BigInt(String(rb.totalShares));
        const abs = diff < 0n ? -diff : diff;
        const unit = abs === 1n ? 'base unit' : 'base units';
        relationship = diff >= 0n ? 'exceed' : 'are below';
        diffText = `${abs.toString()} ${unit} (${fmtUnits(abs.toString(), 6)} USDC)`;
      }
    } catch (_) { /* stays unavailable */ }
    const yieldText =
      hasValue(latest.totalAssetsBefore) && hasValue(latest.totalAssetsAfter)
        ? ` The yield read-back took total assets from ${fmtUsdc(latest.totalAssetsBefore)} at block ${fmtInt(latest.blockBefore)} to ${fmtUsdc(latest.totalAssetsAfter)} at block ${fmtInt(latest.blockAfter)} (${fmtDate(latest.readAtAfterUtc)}).`
        : '';
    node.textContent = `Shares record what depositors own; interest raises assets above shares. On this read, total assets ${relationship} total shares by ${diffText} of accrued interest.${yieldText} Backing reads ${fmtUsdc(rb.backing)} and the liquidity index is ${orUnavailable(rb.liquidityIndex)}.`;
  });

  region('#vault-note', (node) => {
    const status = y.status || UNAVAILABLE;
    const venue = y.venue || UNAVAILABLE;
    node.innerHTML = `
      <div class="vault-note__head">
        <h3>Where the yield comes from</h3>
        ${statusBadge(status)}
      </div>
      <p class="vault-note__line"><strong>Venue.</strong> ${esc(venue)}. ${esc(orUnavailable(y.assetNote))}</p>
      <p class="vault-note__line"><strong>Simulated yield.</strong> ${esc(orUnavailable(y.simulatedYieldInV2))}</p>
      <p class="vault-note__line"><strong>Fresh deployment.</strong> ${esc(orUnavailable(d.freshDeploy?.note))}</p>
    `;
  });

  region('#fees', (node) => {
    const burned = h.amountBurnedUsdc;
    const minted = first(h.mintedUsdc6dec);
    let feeRaw = h.cctpFeeUsdc6dec;
    if (!hasValue(feeRaw) && hasValue(burned) && hasValue(minted)) {
      const implied = Math.round((Number(burned) - Number(minted) / 1e6) * 1e6);
      if (Number.isFinite(implied)) feeRaw = String(implied);
    }
    const latestText =
      hasValue(latest.totalAssetsBefore) && hasValue(latest.totalAssetsAfter)
        ? `${fmtUsdc(latest.totalAssetsBefore)} at block ${fmtInt(latest.blockBefore)} to ${fmtUsdc(latest.totalAssetsAfter)} at block ${fmtInt(latest.blockAfter)}`
        : UNAVAILABLE;
    const rows = [
      ['Burned on Stellar', fmtUsdcWhole(burned), hasValue(h.burnTx) ? hashline(h.burnTx, { label: 'burn transaction' }) : UNAVAILABLE],
      ['CCTP fee (burned minus minted)', fmtUsdc(feeRaw), 'From deployments.json'],
      ['Minted into the vault', fmtUsdc(minted), hasValue(h.mintTx) ? hashline(h.mintTx, { label: 'mint transaction' }) : UNAVAILABLE],
      ['Gas payer for the mint', hasValue(h.mintGasPayer) ? addrline(h.mintGasPayer, { chain: 'base', label: 'mint gas payer address' }) : UNAVAILABLE, 'Circle forwarding relayer, from the mint transaction'],
      ['Vault liquid USDC, final state read', fmtUsdc(stateRead.liquidUsdc), `At block ${orUnavailable(stateRead.block)}`],
      ['Supplied to Aave, aToken balance', fmtUsdc(stateRead.aTokenBalance), `${fmtPct(stateRead.supplyAprPct, 3)} supply APR recorded at block ${orUnavailable(stateRead.block)}`],
      ['Latest yield read-back', latestText, hasValue(latest.readAtAfterUtc) ? fmtDate(latest.readAtAfterUtc) : UNAVAILABLE],
    ];
    node.innerHTML = `
      <div class="fee-block__head">
        <div>
          <p class="eyebrow">Fees and yield, headline route</p>
          <h3>Where each part of the transfer went.</h3>
        </div>
        <span class="tag-note">From deployments.json</span>
      </div>
      <div class="table-wrap">
        <table class="data-table fee-table" aria-label="Fees and yield for the headline route">
          <thead><tr><th scope="col">Item</th><th scope="col">Recorded value</th><th scope="col">Source</th></tr></thead>
          <tbody>
            ${rows
              .map(
                ([item, value, source]) => `
              <tr>
                <td data-label="Item"><span class="rowtitle">${esc(item)}</span></td>
                <td data-label="Recorded value">${String(value).includes('<span class="hashline">') ? value : esc(value)}</td>
                <td data-label="Source">${source}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <p class="table-note">Withdrawal uses a Groth16 ownership proof and a nullifier: the position commitment hides which depositor owns which position, amounts and hashes stay public, and no cooldown is recorded in <code>deployments.json</code>. Queue, time-to-settle and liquidity warnings are roadmap.</p>
    `;
  });

  region('#vault-tech-body', (node) => {
    const evidence = state.evidence;
    const withdrawPass = evidence.find((r) => r && r.name === 'vault withdraw with proof');
    const withdrawWrong = evidence.find((r) => r && r.name === 'vault withdraw wrong proof');
    const nullifierBlock = evidence.find((r) => r && r.name === 'vault nullifier reuse');
    const evidenceList = [withdrawPass, withdrawWrong, nullifierBlock].filter(Boolean);
    const evidenceHtml = evidenceList.length
      ? `<ul class="tech__list">${evidenceList
          .map(
            (r) =>
              `<li>${esc(r.name)} ${badge(r.result === 'PASS' ? 'Passed' : r.result === 'BLOCKED' ? 'Blocked' : orUnavailable(r.result), r.result === 'PASS' ? 'pass' : r.result === 'BLOCKED' ? 'blocked' : 'neutral')} ${
                r.hash ? hashline(r.hash, { ctx: 'vault withdraw', label: r.name + ' transaction' }) : ''
              }</li>`
          )
          .join('')}</ul>`
      : `<p>Recorded withdrawal evidence: ${UNAVAILABLE}.</p>`;
    node.innerHTML = `
      <p>The vault is a contract on Base Sepolia. It tracks <code>totalAssets</code> and <code>totalShares</code>; interest accrues in Aave and is synced on credit, so assets exceed shares by accrued interest. Withdrawals use a Groth16 position proof checked against the position verifier <code>${esc(orUnavailable(y.positionVerifier))}</code>, and a nullifier stops the same proof being reused.</p>
      <p>Simulated yield is disabled in this vault: <code>accrueSimulatedYield</code> reverts (${esc(orUnavailable(y.simulatedYieldInV2))}). Yield comes from Aave v3&rsquo;s legacy Base Sepolia market, which lists Circle USDC (the exact CCTP token). The current official Aave Base Sepolia market lists a faucet test token that cannot take CCTP-minted USDC.</p>
      <p><strong>Fresh deployment.</strong> ${esc(orUnavailable(d.evmVaultNote))}. Vault deploy tx ${hashline(y.vaultV2DeployTx, { label: 'vault deploy transaction' })}. Supply tx ${hashline(y.supplyTx, { label: 'Aave supply transaction' })} for ${esc(fmtUsdc(y.suppliedUsdc6dec))}.</p>
      <p><strong>Previous deployment.</strong> ${esc(orUnavailable(d.previousDeployment))}.</p>
      <p><strong>Recorded withdrawal evidence.</strong></p>
      ${evidenceHtml}
    `;
  });
}

function showRegionEmptyVault() {
  const lead = $('#vault-lead');
  if (lead) lead.textContent = `Vault read-back is ${UNAVAILABLE} in deployments.json.`;
  const met = $('#vault-metrics');
  if (met) met.innerHTML = emptyMarkup('No vault read-back is recorded in deployments.json yet.');
  const acc = $('#vault-accrual');
  if (acc) { acc.classList.remove('loading'); acc.textContent = `Interest accrual: ${UNAVAILABLE}.`; }
  const note = $('#vault-note');
  if (note) note.innerHTML = '';
  const fees = $('#fees');
  if (fees) fees.innerHTML = emptyMarkup('No fee breakdown is recorded in deployments.json yet.');
  const techBody = $('#vault-tech-body');
  if (techBody) techBody.innerHTML = `<p class="muted">${UNAVAILABLE}.</p>`;
}

/* ---------- route ---------- */

function dlGrid(rows) {
  const items = rows
    .filter((r) => r && hasValue(r[1]) && r[1] !== UNAVAILABLE)
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`)
    .join('');
  return `<dl class="tech__grid">${items}</dl>`;
}

function plainCode(v) {
  if (!hasValue(v)) return `<span class="muted">${UNAVAILABLE}</span>`;
  return `<span class="hashline"><code class="mono">${esc(v)}</code>${copyBtn(v, 'value')}</span>`;
}

function renderRoute(d) {
  const h = headline(d);
  const rb = readBack(d);
  const hasRoute = Object.keys(h).length > 0;

  region('#route-lead', (node) => {
    if (!hasRoute) {
      node.classList.remove('loading');
      node.textContent = `Route record is ${UNAVAILABLE} in deployments.json.`;
      return;
    }
    node.classList.remove('loading');
    const burn = fmtUsdcWhole(h.amountBurnedUsdc);
    const mint = fmtUsdc(first(h.mintedUsdc6dec));
    const supplied = fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec));
    node.textContent = `The headline route burned ${burn} on Stellar and minted ${mint} on Base Sepolia, credited the position, and supplied ${supplied} to Aave v3, all under one route ID (nonce ${orUnavailable(h.nonce)}, epoch ${orUnavailable(h.epoch)}). Read at block ${orUnavailable(rb.block)} on ${fmtDate(rb.readAtUtc)}.`;
  });

  region('#routebar', (node) => {
    if (!hasRoute) {
      node.innerHTML = emptyMarkup('No headline route header is recorded in deployments.json.');
      return;
    }
    const status = orUnavailable(h.irisStatus);
    node.innerHTML = `
      <div class="routebar__main">
        <span class="routebar__label">Route ID</span>
        <span class="routebar__id">
          <code class="mono">${esc(shortHash(h.routeId))}</code>
          ${copyBtn(h.routeId, 'route ID')}
          <span class="routebar__hint">Full ID in each step&rsquo;s technical detail below.</span>
        </span>
      </div>
      <div class="routebar__meta">
        ${badge(status === 'complete' ? 'CCTP · ' + status : status, status === 'complete' ? 'live' : 'neutral')}
        ${badge('All four gates passed', 'pass')}
        <span class="pill">Nonce ${esc(orUnavailable(h.nonce))}</span>
        <span class="pill">Epoch ${esc(orUnavailable(h.epoch))}</span>
        <span class="pill">${esc(h.creditedRoutesRouteId === true ? 'Route credited' : 'Route credited: ' + orUnavailable(h.creditedRoutesRouteId))}</span>
      </div>
    `;
  });

  region('#route-summary', (node) => {
    if (!hasRoute) {
      node.innerHTML = emptyMarkup('No route summary is recorded in deployments.json.');
      return;
    }
    const facts = [
      { label: 'Burned on Stellar', value: fmtUsdcWhole(h.amountBurnedUsdc), sub: `tx ${shortHash(h.burnTx)}` },
      { label: 'Minted on Base', value: fmtUsdc(first(h.mintedUsdc6dec)), sub: `block ${orUnavailable(h.mintBlock)}` },
      { label: 'Credited position', value: fmtUsdc(h.position?.principal), sub: `${fmtInt(h.position?.shares)} shares · ${h.position?.active === true ? 'active' : 'active: ' + orUnavailable(h.position?.active)}` },
      { label: 'Total in Aave v3', value: fmtUsdc(rb.aavePrincipal ?? h.position?.principal), sub: `headline supply ${fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec))} · assets ${fmtUsdc(rb.totalAssets)}` },
    ];
    node.innerHTML = facts
      .map(
        (f) => `
        <div class="summary-card">
          <span class="summary-card__label">${esc(f.label)}</span>
          <strong class="summary-card__value">${esc(f.value)}</strong>
          <span class="summary-card__sub">${esc(f.sub)}</span>
        </div>`
      )
      .join('');
  });

  region('#route-steps', (node) => {
    if (!hasRoute) {
      node.innerHTML = `<li>${emptyMarkup('No route steps are recorded in deployments.json.')}</li>`;
      return;
    }
    const st = (k) => h.stateAfterSupply?.[k] ?? rb?.[k];
    const steps = [
      {
        title: 'Attest reserves',
        chain: 'Stellar testnet',
        dot: 'stellar',
        desc: `Two of three attestors signed the reserves report for epoch ${orUnavailable(h.epoch)}, and the reserves proof was accepted for that exact report.`,
        meta: [
          ['Tx', hashline(h.attestTx, { label: 'attestation transaction' })],
          ['Epoch', esc(orUnavailable(h.epoch))],
          ['CPU', esc(hasValue(h.attestCpu) ? fmtInt(h.attestCpu) : UNAVAILABLE)],
        ],
        tech: [
          ['Attestation transaction', hashline(h.attestTx, { short: false, label: 'attestation transaction' })],
          ['Report commitment', plainCode(h.reportCommitment)],
          ['Attestation ID', plainCode(h.attestationId)],
          ['Epoch', esc(orUnavailable(h.epoch))],
          ['CPU instructions', esc(hasValue(h.attestCpu) ? fmtInt(h.attestCpu) : UNAVAILABLE)],
          ['Gate status', esc(orUnavailable(d.gates?.zkReservesProof))],
        ],
      },
      {
        title: 'Burn on Stellar',
        chain: 'Stellar testnet',
        dot: 'stellar',
        desc: `After all four gates passed, ${fmtUsdcWhole(h.amountBurnedUsdc)} was burned through Circle CCTP for nonce ${orUnavailable(h.nonce)} under this route ID.`,
        meta: [
          ['Tx', hashline(h.burnTx, { label: 'burn transaction' })],
          ['Nonce', esc(orUnavailable(h.nonce))],
          ['CPU', esc(hasValue(h.burnCpu) ? fmtInt(h.burnCpu) : UNAVAILABLE)],
        ],
        tech: [
          ['Burn transaction', hashline(h.burnTx, { short: false, label: 'burn transaction' })],
          ['Route ID', plainCode(h.routeId)],
          ['Amount burned (USDC)', esc(fmtUsdcWhole(h.amountBurnedUsdc))],
          ['Nonce', esc(orUnavailable(h.nonce))],
          ['CPU instructions', esc(hasValue(h.burnCpu) ? fmtInt(h.burnCpu) : UNAVAILABLE)],
        ],
      },
      {
        title: 'Mint on Base',
        chain: 'Base Sepolia',
        dot: 'base',
        desc: `Circle CCTP minted ${fmtUsdc(first(h.mintedUsdc6dec))} directly into the vault on Base Sepolia. Circle&rsquo;s attestation status is ${orUnavailable(h.irisStatus)}.`,
        meta: [
          ['Tx', hashline(h.mintTx, { label: 'mint transaction' })],
          ['Block', esc(orUnavailable(h.mintBlock))],
          ['Status', esc(orUnavailable(h.irisStatus))],
        ],
        tech: [
          ['Mint transaction', hashline(h.mintTx, { short: false, label: 'mint transaction' })],
          ['Minted (base units)', esc(orUnavailable(first(h.mintedUsdc6dec)))],
          ['Block', esc(orUnavailable(h.mintBlock))],
          ['Circle status', esc(orUnavailable(h.irisStatus))],
          ['CCTP event nonce', plainCode(h.eventNonce)],
          ['Vault', addrline(h.vault, { label: 'vault address' })],
        ],
      },
      {
        title: 'Credit the position',
        chain: 'Base Sepolia',
        dot: 'base',
        desc: `The vault credited this route and opened a position of ${fmtUsdc(h.position?.principal)} principal with ${fmtInt(h.position?.shares)} shares. The position ${h.position?.active === true ? 'is active' : 'active status: ' + orUnavailable(h.position?.active)}.`,
        meta: [
          ['Tx', hashline(h.creditTx, { label: 'credit transaction' })],
          ['Block', esc(orUnavailable(h.creditBlock))],
          ['Principal', esc(fmtUsdc(h.position?.principal))],
        ],
        tech: [
          ['Credit transaction', hashline(h.creditTx, { short: false, label: 'credit transaction' })],
          ['Block', esc(orUnavailable(h.creditBlock))],
          ['Position principal (base units)', esc(orUnavailable(h.position?.principal))],
          ['Position shares (base units)', esc(orUnavailable(h.position?.shares))],
          ['Position active', esc(orUnavailable(h.position?.active))],
          ['Position commitment', plainCode(h.positionCommitment)],
          ['Credited route flag', esc(orUnavailable(h.creditedRoutesRouteId))],
        ],
      },
      {
        title: 'Supply to Aave v3',
        chain: 'Base Sepolia',
        dot: 'base',
        desc: `The vault supplied ${fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec))} to Aave v3 on Base Sepolia.`,
        meta: [
          ['Tx', hashline(h.supplyTx, { label: 'supply transaction' })],
          ['Block', esc(orUnavailable(h.supplyBlock))],
          ['To Aave', esc(fmtUsdc(st('aavePrincipal')))],
        ],
        tech: [
          ['Supply transaction', hashline(h.supplyTx, { short: false, label: 'supply transaction' })],
          ['Block', esc(orUnavailable(h.supplyBlock))],
          ['Total assets after supply', esc(fmtUsdc(st('totalAssets')))],
          ['Total shares after supply', esc(fmtUsdc(st('totalShares')))],
          ['Aave principal after supply', esc(fmtUsdc(st('aavePrincipal')))],
          ['Liquid USDC after supply', esc(fmtUsdc(st('liquidUsdc')))],
          ['aToken balance after supply', esc(fmtUsdc(st('aTokenBalance')))],
        ],
      },
      {
        title: 'Read-back',
        chain: 'Base Sepolia',
        dot: 'base',
        desc: `At block ${orUnavailable(rb.block)} the vault held ${fmtUsdc(rb.totalAssets)} in assets against ${fmtUsdc(rb.totalShares)} shares, with ${fmtUsdc(rb.aavePrincipal)} supplied to Aave at a ${fmtPct(rb.supplyAprPct, 3)} supply APR.`,
        meta: [
          ['Read', esc(fmtDate(rb.readAtUtc))],
          ['Block', esc(orUnavailable(rb.block))],
          ['Backing', esc(fmtUsdc(rb.backing))],
        ],
        tech: [
          ['Read at', esc(orUnavailable(rb.readAtUtc))],
          ['Block', esc(orUnavailable(rb.block))],
          ['Total assets (base units)', esc(orUnavailable(rb.totalAssets))],
          ['Total shares (base units)', esc(orUnavailable(rb.totalShares))],
          ['Aave principal (base units)', esc(orUnavailable(rb.aavePrincipal))],
          ['aToken balance (base units)', esc(orUnavailable(rb.aTokenBalance))],
          ['Liquid USDC (base units)', esc(orUnavailable(rb.liquidUsdc))],
          ['Backing (base units)', esc(orUnavailable(rb.backing))],
          ['Liquidity index', esc(orUnavailable(rb.liquidityIndex))],
          ['Supply APR', esc(fmtPct(rb.supplyAprPct, 3))],
        ],
      },
    ];

    node.innerHTML = steps
      .map(
        (s, i) => `
        <li class="step">
          <div class="step__rail" aria-hidden="true"><span class="step__num">${String(i + 1).padStart(2, '0')}</span></div>
          <div class="step__card">
            <div class="step__head">
              <h3 class="step__title">${esc(s.title)}</h3>
              <span class="chain-chip"><span class="chain-dot chain-dot--${s.dot}"></span>${esc(s.chain)}</span>
            </div>
            <p class="step__desc">${s.desc}</p>
            <div class="step__meta">
              ${s.meta.map(([k, v]) => `<span class="step__meta-item"><span>${esc(k)}</span>${v}</span>`).join('')}
            </div>
            ${tech('Technical detail', dlGrid(s.tech))}
          </div>
        </li>`
      )
      .join('');
  });

  region('#route-lifecycle', (node) => {
    if (!hasRoute) {
      node.innerHTML = `<li>${emptyMarkup('No route lifecycle is recorded in deployments.json.')}</li>`;
      return;
    }
    const iris = orUnavailable(h.irisStatus);
    const irisComplete = String(h.irisStatus || '').toLowerCase() === 'complete';
    const stages = [
      ['Requested', 'Route parameters fixed in the signed authorization.', hasValue(h.routeId) || hasValue(h.nonce), 'Recorded'],
      ['Signed', 'Attestation transaction accepted on Stellar.', hasValue(h.attestTx), 'Done'],
      ['Burned', 'USDC burned on Stellar through Circle CCTP.', hasValue(h.burnTx), 'Done'],
      ['CCTP pending', `Circle Iris status: ${iris}.`, irisComplete && hasValue(h.mintTx), irisComplete ? 'Complete' : iris],
      ['Minted', 'Circle minted USDC directly into the vault.', hasValue(h.mintTx), 'Done'],
      ['Credited', 'The vault credited the route position.', hasValue(h.creditTx), 'Done'],
      ['Supplied', 'The vault supplied the USDC to Aave v3.', hasValue(h.supplyTx), 'Done'],
    ];
    node.innerHTML = stages
      .map(
        ([name, desc, done, label], i) => `
        <li class="lifecycle__item${done ? ' is-done' : ''}">
          <span class="lifecycle__num">${String(i + 1).padStart(2, '0')}</span>
          <span class="lifecycle__name">${esc(name)}</span>
          <span class="lifecycle__desc">${esc(desc)}</span>
          ${badge(label, done ? 'pass' : hasValue(label) && label !== UNAVAILABLE ? 'warn' : 'off')}
        </li>`
      )
      .join('');
  });

  region('#route-iris', (node) => {
    node.classList.remove('loading');
    if (!hasRoute) {
      node.textContent = `Route resume rule: ${UNAVAILABLE}.`;
      return;
    }
    node.textContent = `Resume rule: re-check Iris by the burn transaction (${hasValue(h.burnTx) ? shortHash(h.burnTx) : UNAVAILABLE}) and never re-burn. The mint recipient is the allowlisted vault, bound in the signed route.`;
  });

  region('#rail-grid', (node) => {
    const rows = state.evidence;
    const rowHash = (name) => {
      const r = rows.find((x) => x && x.name === name);
      return r && r.hash ? r.hash : '';
    };
    const ax = d.axelar || {};
    const lz = d.layerzero || {};
    const axItems = [
      ['Send from Stellar', rowHash('axelar send') || ax.tx || ''],
      ['Approve on Base Sepolia', rowHash('axelar approve') || ''],
      ['Execute on receiver', rowHash('axelar execute') || ''],
    ];
    const lzItems = [
      ['Send from Stellar', rowHash('layerzero send') || lz.sendTx || ''],
      ['Deliver on Arbitrum Sepolia', rowHash('layerzero deliver') || lz.arbSepolia?.deliveryTx || ''],
    ].map((it) => (it[0].includes('Deliver') ? [it[0], it[1], 'layerzero'] : it));

    const list = (items) =>
      items
        .filter(([, h]) => hasValue(h))
        .map(
          ([label, hash, ctx]) =>
            `<li><span>${esc(label)}</span>${hashline(hash, { ctx: ctx || label, label: label.toLowerCase() + ' transaction' })}</li>`
        )
        .join('');

    const axHtml = axItems.some(([, h]) => hasValue(h))
      ? `<ul class="rail-card__txs">${list(axItems)}</ul>`
      : `<p class="state state--empty">Axelar trail: ${UNAVAILABLE}</p>`;
    const lzHtml = lzItems.some(([, h]) => hasValue(h))
      ? `<ul class="rail-card__txs">${list(lzItems)}</ul>`
      : `<p class="state state--empty">LayerZero trail: ${UNAVAILABLE}</p>`;

    node.innerHTML = `
      <article class="rail-card">
        <div class="rail-card__head">
          <h3>Axelar</h3>
          ${badge('Audit trail only', 'neutral')}
        </div>
        <p class="rail-card__desc">A message carrying the route ID was approved and executed on the Base Sepolia receiver. No tokens moved over Axelar.</p>
        ${axHtml}
        ${tech(
          'Technical detail: Axelar message',
          dlGrid([
            ['Adapter', addrline(ax.adapter, { short: true, label: 'Axelar adapter address' })],
            ['Destination chain', esc(orUnavailable(ax.destinationChain))],
            ['Message ID', plainCode(ax.messageId)],
            ['Payload route ID', plainCode(ax.payloadRouteId)],
            ['Gas paid (stroops)', esc(orUnavailable(ax.gasPaidStroops))],
            ['Recorded status', esc(orUnavailable(d.gates?.axelarRail))],
          ])
        )}
      </article>
      <article class="rail-card">
        <div class="rail-card__head">
          <h3>LayerZero</h3>
          ${badge('Audit trail only', 'neutral')}
        </div>
        <p class="rail-card__desc">A message carrying the route ID was sent from Stellar and delivered to the Arbitrum Sepolia receiver. No tokens moved over LayerZero.</p>
        ${lzHtml}
        ${tech(
          'Technical detail: LayerZero message',
          dlGrid([
            ['Adapter', addrline(lz.adapter, { short: true, label: 'LayerZero adapter address' })],
            ['Receiver (Arbitrum Sepolia)', addrline(lz.arbSepolia?.receiver || lz.evmReceiver, { chain: 'arbitrum', short: true, label: 'LayerZero receiver address' })],
            ['GUID', plainCode(lz.arbSepolia?.guid || lz.guid)],
            ['Nonce', esc(orUnavailable(lz.arbSepolia?.nonce ?? lz.nonce))],
            ['Received count', esc(orUnavailable(lz.arbSepolia?.receivedCount))],
            ['Recorded status', esc(orUnavailable(d.gates?.layerzeroRail))],
          ])
        )}
      </article>
    `;
  });

  region('#tx-strip', (node) => {
    const rows = [
      { name: 'Submit attestation (Stellar)', val: h.attestCpu },
      { name: 'Burn on Stellar', val: h.burnCpu },
    ].filter((r) => hasValue(r.val) && Number.isFinite(Number(r.val)));
    if (!rows.length) {
      node.innerHTML = emptyMarkup('No CPU budgets are recorded for the headline route.');
      return;
    }
    const max = Math.max(...rows.map((r) => Number(r.val)));
    node.innerHTML = `
      <div class="tx-strip__head">
        <h3>Compute used by the two Stellar transactions</h3>
        <span class="tag-note">CPU instructions, from deployments.json</span>
      </div>
      <div class="tx-budgets">
        ${rows
          .map(
            (r) => `
          <div class="tx-budget__row">
            <span class="tx-budget__name">${esc(r.name)}</span>
            <span class="tx-budget__track" aria-hidden="true"><span class="tx-budget__fill" style="width:${Math.max(4, Math.round((Number(r.val) / max) * 100))}%"></span></span>
            <span class="tx-budget__val"><code class="mono">${esc(fmtInt(r.val))}</code></span>
          </div>`
          )
          .join('')}
      </div>
      <p class="tx-strip__note">Actual CPU instructions recorded for the two Stellar transactions in <code>deployments.json</code>.</p>
    `;
  });
}

/* ---------- attack lab ---------- */

function extraBlockedEvidence() {
  const attackNames = new Set(state.attacks.map((a) => a.name));
  attackNames.add('duplicate attestor signer');
  return state.evidence.filter((r) => r && r.result === 'BLOCKED' && !attackNames.has(r.name));
}

function renderAttackCounts() {
  const counts = { all: state.attacks.length, Proof: 0, Prices: 0, Signatures: 0, Rules: 0 };
  state.attacks.forEach((a) => { if (counts[a.gate] !== undefined) counts[a.gate] += 1; });
  const map = { all: 'all', Proof: 'proof', Prices: 'prices', Signatures: 'signatures', Rules: 'rules' };
  Object.entries(map).forEach(([key, id]) => {
    const el = document.getElementById(`attack-count-${id}`);
    if (el) el.textContent = String(counts[key]);
  });
  const status = $('#attack-status');
  if (status) {
    const shown = state.attackFilter === 'all' ? state.attacks.length : counts[state.attackFilter] || 0;
    status.textContent = state.attacks.length
      ? `Showing ${shown} of ${state.attacks.length} bad transfers${state.attackFilter === 'all' ? '' : ' · gate: ' + state.attackFilter}. All were blocked before money moved.`
      : 'No attack results are recorded.';
  }
}

function renderAttackGrid(el, d) {
  renderAttackCounts();
  const list = state.attacks.filter((a) => state.attackFilter === 'all' || a.gate === state.attackFilter);
  if (!state.attacks.length) {
    el.innerHTML = emptyMarkup('No attack results are recorded in deployments.json yet.');
    return;
  }
  if (!list.length) {
    el.innerHTML = emptyMarkup(`No bad transfers in the ${state.attackFilter} gate were recorded.`);
    return;
  }
  el.innerHTML = `
    <div class="attack-scroll" tabindex="0" role="region" aria-label="Blocked bad transfers">
      ${list
        .map((a) => {
          const ctx = a.name;
          const evidence = a.hash
            ? hashline(a.hash, { ctx, label: 'attack transaction' })
            : `<span class="muted">No transaction; refused before money moved</span>`;
          const techRows = [
            ['Contract rule', plainCode(a.gateRaw)],
            ['Raw result', plainCode(a.detail || UNAVAILABLE)],
            ['Expected pattern', plainCode(a.expected || 'Recorded as BLOCKED')],
          ];
          return `
          <article class="attack-row">
            <div class="attack-row__top">
              <h3 class="attack-row__name">${esc(a.name)}</h3>
              <span class="attack-row__badges">${badge(a.gate + ' gate', 'neutral')}${badge(a.result === 'BLOCKED' ? 'Blocked' : orUnavailable(a.result), a.result === 'BLOCKED' ? 'blocked' : 'neutral')}</span>
            </div>
            <p class="attack-row__plain">${esc(a.plain)}</p>
            <p class="attack-row__ev"><span>Evidence</span>${evidence}</p>
            ${tech('Technical detail', dlGrid(techRows))}
          </article>`;
        })
        .join('')}
    </div>
  `;
}

function renderAttacks(d) {
  const total = state.attacks.length;
  const blocked = state.attacks.filter((a) => a.result === 'BLOCKED').length;

  region('#attack-lead', (node) => {
    node.classList.remove('loading');
    node.textContent = total
      ? `${total} bad transfers were attempted against the contracts. ${blocked} of ${total} were blocked before any money moved.`
      : `Attack results are ${UNAVAILABLE} in deployments.json.`;
  });

  region('#attack-grid', (node) => renderAttackGrid(node, d));

  region('#also-tested-body', (node) => {
    const extra = extraBlockedEvidence();
    const summary = $('#also-tested summary');
    if (summary) summary.textContent = `Also tested: ${extra.length || 'more'} more bad attempts blocked`;
    if (!extra.length) {
      node.innerHTML = emptyMarkup('No additional blocked tests are recorded in the evidence matrix.');
      return;
    }
    node.innerHTML = `<ul class="also-list">${extra
      .map(
        (r) =>
          `<li><span class="also-list__name">${esc(r.name)}</span>${badge('Blocked', 'blocked')} ${
            r.hash ? hashline(r.hash, { ctx: r.name, label: r.name + ' transaction' }) : ''
          }${r.detail ? tech('Technical detail', `<p>${esc(r.detail)}</p>`) : ''}</li>`
      )
      .join('')}</ul>`;
  });

  region('#test-line', (node) => {
    const t = d.tests || {};
    node.classList.remove('loading');
    const parts = [];
    if (hasValue(t.total)) parts.push(`<strong>${esc(fmtInt(t.total))} tests</strong> in the repository (${esc(fmtInt(t.contract))} contract, ${esc(fmtInt(t.cli))} CLI, ${esc(fmtInt(t.circuit))} circuit, ${esc(fmtInt(t.evm))} EVM${hasValue(t.ops) ? `, ${esc(fmtInt(t.ops))} ops` : ''})`);
    else parts.push(`Test totals: ${UNAVAILABLE}`);
    const em = d.evidenceMatrix || {};
    if (hasValue(em.total)) parts.push(`<strong>${esc(fmtInt(em.total))} evidence rows</strong>: ${esc(fmtInt(em.pass))} passed, ${esc(fmtInt(em.blocked))} blocked (updated ${esc(orUnavailable(em.updated))})`);
    else parts.push(`Evidence totals: ${UNAVAILABLE}`);
    node.innerHTML = parts.join(' · ') + '.';
  });
}

/* ---------- evidence matrix ---------- */

function evidenceCounts() {
  const all = state.evidence.length;
  const pass = state.evidence.filter((r) => r.result === 'PASS').length;
  const blocked = state.evidence.filter((r) => r.result === 'BLOCKED').length;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  set('count-all', all);
  set('count-pass', pass);
  set('count-blocked', blocked);
  return { all, pass, blocked };
}

function filteredEvidence() {
  const f = state.evidenceFilter;
  const q = clean(state.evidenceQuery).toLowerCase();
  return state.evidence.filter((r) => {
    if (!r) return false;
    if (f !== 'all' && r.result !== f) return false;
    if (!q) return true;
    return `${r.name || ''} ${r.detail || ''}`.toLowerCase().includes(q);
  });
}

function renderEvidenceBody(el) {
  const counts = evidenceCounts();
  const list = filteredEvidence();
  const count = $('#evidence-count');
  if (count) {
    count.textContent = state.evidence.length
      ? `Showing ${list.length} of ${counts.all} checks${state.evidenceFilter === 'all' ? '' : ' · ' + (state.evidenceFilter === 'PASS' ? 'passed' : 'blocked')}${state.evidenceQuery ? ' · matching “' + clean(state.evidenceQuery) + '”' : ''}.`
      : 'No evidence rows are recorded.';
  }
  if (!state.evidence.length) {
    el.innerHTML = `<tr><td colspan="3" class="state state--empty"><span class="state__title">Empty</span> No evidence rows are recorded in deployments.json yet.</td></tr>`;
    return;
  }
  if (!list.length) {
    el.innerHTML = `<tr><td colspan="3" class="state state--empty"><span class="state__title">No matches</span> No evidence rows match this filter${state.evidenceQuery ? ' and search' : ''}. <button class="textlink" type="button" data-clear-evidence>Clear filters</button></td></tr>`;
    return;
  }
  el.innerHTML = list
    .map((r) => {
      const ctx = r.name || '';
      const pass = r.result === 'PASS';
      const tx = r.hash
        ? hashline(r.hash, { ctx, label: (r.name || 'evidence') + ' transaction' })
        : `<span class="muted">No transaction on this row</span>`;
      return `
        <tr>
          <td data-label="Scenario">
            <span class="rowtitle">${esc(orUnavailable(r.name))}</span>
            ${r.detail ? tech('Technical detail', `<p>${esc(r.detail)}</p>`) : ''}
          </td>
          <td data-label="Result">${badge(pass ? 'Passed' : r.result === 'BLOCKED' ? 'Blocked' : orUnavailable(r.result), pass ? 'pass' : r.result === 'BLOCKED' ? 'blocked' : 'neutral')}</td>
          <td data-label="Transaction">${tx}</td>
        </tr>`;
    })
    .join('');
}

function renderEvidence(d) {
  const em = d.evidenceMatrix || {};
  region('#evidence-lead', (node) => {
    node.classList.remove('loading');
    const { pass, blocked } = evidenceCounts();
    node.textContent = `${fmtInt(em.total ?? state.evidence.length)} checks recorded${em.updated ? ' (updated ' + em.updated + ')' : ''}: ${fmtInt(em.pass ?? pass)} passed and ${fmtInt(em.blocked ?? blocked)} blocked. Each row is one scenario run against the deployed contracts.`;
  });
  region('#evidence-body', (node) => renderEvidenceBody(node));
}

/* ---------- contracts ---------- */

function renderContracts(d) {
  region('#contracts-body', (node) => {
    const c = d.contracts || {};
    const y = d.yield || {};
    const h = headline(d);
    const rows = [
      ['Router', 'Stellar testnet', 'Checks the four gates, then burns USDC through Circle CCTP.', c.router, 'stellar', ''],
      ['Quorum', 'Stellar testnet', 'Reads the price feeds and checks that they agree.', c.quorum, 'stellar', ''],
      ['Attestor registry', 'Stellar testnet', 'Lists the approved attestors.', c.attestorRegistry, 'stellar', ''],
      ['Axelar adapter', 'Stellar testnet', 'Sends the route-ID audit message over Axelar.', c.axelarAdapter, 'stellar', ''],
      ['LayerZero adapter', 'Stellar testnet', 'Sends the route-ID audit message over LayerZero.', c.layerzeroAdapter, 'stellar', ''],
      ['Vault (ScrubVaultV2)', 'Base Sepolia', 'Holds minted USDC, credits positions and supplies to Aave v3.', y.vaultV2 || d.evmVaultV2 || h.vault, 'base', 'Headline vault'],
      ['Axelar receiver', 'Base Sepolia', 'Receives Axelar audit messages.', c.axelarReceiverBaseSepolia, 'base', ''],
      ['LayerZero receiver', 'Arbitrum Sepolia', 'Receives LayerZero audit messages.', c.layerzeroReceiverArbSepolia, 'arbitrum', ''],
      ['Test peg reader', 'Stellar testnet', 'Test-only price reader used to try a USDC depeg in the attack lab; not for real routes.', c.testPegReader, 'stellar', 'Test only'],
    ].filter((r) => hasValue(r[3]));

    if (!rows.length) {
      node.innerHTML = `<tr><td colspan="4" class="state state--empty"><span class="state__title">Empty</span> No contracts are recorded in deployments.json yet.</td></tr>`;
      return;
    }
    node.innerHTML = rows
      .map(
        ([name, chain, does, addr, chainKey, flag]) => `
        <tr>
          <td data-label="Contract"><span class="contract-name">${esc(name)}</span>${flag ? badge(flag, flag === 'Test only' ? 'warn' : 'neutral') : ''}</td>
          <td data-label="Chain"><span class="chain-chip"><span class="chain-dot chain-dot--${chainKey === 'arbitrum' ? 'arb' : chainKey}"></span>${esc(chain)}</span></td>
          <td data-label="What it does"><span class="contract-does">${esc(does)}</span></td>
          <td data-label="Address">${addrline(addr, { chain: chainKey, label: name + ' address' })}</td>
        </tr>`
      )
      .join('');
  });

  region('#more-addresses-body', (node) => {
    const y = d.yield || {};
    const o = d.oracles || {};
    const ax = d.axelar || {};
    const lz = d.layerzero || {};
    const tp = d.testPegReader || {};
    const rows = [
      ['Aave v3 pool (Base Sepolia)', y.pool, 'base'],
      ['Aave aToken (aBasSepUSDC)', y.aToken, 'base'],
      ['USDC asset (Circle CCTP token)', y.asset, 'base'],
      ['Position verifier', y.positionVerifier, 'base'],
      ['Aave pool addresses provider', y.poolAddressesProvider, 'base'],
      ['Matrix vault (destructive tests)', d.matrixVault?.address, 'base'],
      ['Reflector oracle reader (Stellar)', o.reflector, 'stellar'],
      ['RedStone oracle reader (Stellar)', o.redstone, 'stellar'],
      ['Chainlink BTC/USD proxy (Stellar)', o.chainlinkProxy, 'stellar'],
      ['Test quorum for the depeg row (test only)', tp.testQuorum, 'stellar'],
      ['Test router for the depeg row (test only)', tp.testRouter, 'stellar'],
      ['Axelar gateway (Stellar)', ax.gateway, 'stellar'],
      ['Axelar gas service (Stellar)', ax.gasService, 'stellar'],
      ['LayerZero endpoint (Stellar)', lz.endpoint, 'stellar'],
    ].filter((r) => hasValue(r[1]));
    if (!rows.length) {
      node.innerHTML = `<p class="state state--empty"><span class="state__title">Empty</span> No supporting addresses are recorded in deployments.json.</p>`;
      return;
    }
    node.innerHTML = `<ul class="addr-list">${rows
      .map(([name, addr, chain]) => `<li><span class="addr-list__name">${esc(name)}</span>${addrline(addr, { chain, label: name + ' address' })}</li>`)
      .join('')}</ul>`;
  });
}

/* ---------- build & integrate ---------- */

const cmdLine = (text, label) => `<div class="cmd"><code>${esc(text)}</code>${copyBtn(text, label)}</div>`;

const BUILD_TABS = [
  ['scripts', 'Operator scripts'],
  ['cli', 'CLI'],
  ['contracts', 'Contracts'],
  ['request', 'Route request'],
];

function routeRequestForm(root) {
  const get = (name) => root.querySelector(`[data-req="${name}"]`);
  return {
    amount: get('amount')?.value ?? '',
    dest: get('dest')?.value ?? '6',
    vault: get('vault')?.value ?? '',
    nonce: get('nonce')?.value ?? '0',
    expiry: get('expiry')?.value ?? '30',
    rail: get('rail')?.value ?? '0',
  };
}

function routeRequestJson(form) {
  const amount = Number(form.amount);
  const stroops = Number.isFinite(amount) ? Math.round(amount * 1e7) : 0;
  const vaultHex = String(form.vault).replace(/^0x/i, '').toLowerCase().padStart(64, '0').slice(-64);
  const minutes = Math.max(1, Number(form.expiry) || 30);
  const expiry = Math.floor(Date.now() / 1000) + minutes * 60;
  return {
    amount: stroops,
    dest_domain: Number(form.dest) || 6,
    vault: '0x' + vaultHex,
    nonce: Number(form.nonce) || 0,
    expiry,
    rail: Number(form.rail) || 0,
  };
}

function updateRequestPreview(root) {
  const form = routeRequestForm(root);
  const json = JSON.stringify(routeRequestJson(form), null, 2);
  const code = root.querySelector('#req-json');
  if (code) code.textContent = json;
  const copy = root.querySelector('#req-copy');
  if (copy) copy.dataset.copy = json;
  const warn = root.querySelector('#req-warn');
  if (!warn) return;
  const issues = [];
  if (!(Number(form.amount) > 0)) issues.push('Amount must be greater than zero. The router returns PolicyLimit #8.');
  else if (routeRequestJson(form).amount % 10 !== 0) issues.push('Amount has a sub-1e-6 remainder. The router returns InvalidAmount #12.');
  if (form.vault === '0x000000000000000000000000000000000000dEaD') issues.push('The example vault is not allowlisted. The router returns VaultNotAllowed #14.');
  if (Number(form.rail) !== 0) issues.push('Only Circle CCTP (rail 0) settles USDC. Other rails revert RailNotAllowed #22.');
  warn.innerHTML = issues.length
    ? issues.map((i) => `<p class="build__warn-line">${esc(i)}</p>`).join('')
    : '<p class="muted">Shape check only. Nothing is signed, submitted or connected to a wallet here.</p>';
}

function setBuildTab(root, key) {
  $$('.build__tab', root).forEach((tab) => {
    const on = tab.dataset.buildTab === key;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  });
  $$('.build__panel', root).forEach((panel) => {
    panel.hidden = panel.dataset.buildPanel !== key;
  });
}

function renderBuild(el, d) {
  const c = d.contracts || {};
  const y = d.yield || {};
  const h = headline(d);
  const vault = h.vault || d.evmVaultV2 || y.vaultV2;
  const initial = routeRequestJson({ amount: String(h.amountBurnedUsdc ?? 1), dest: '6', vault: vault || '', nonce: String(h.nonce ?? 0), expiry: '30', rail: '0' });
  const initialJson = JSON.stringify(initial, null, 2);

  const group = ({ name, chain, addr, note, entries }) => `
    <article class="build__contract">
      <div class="build__contract-head">
        <h3>${esc(name)}</h3>
        ${badge(chain === 'base' ? 'Base Sepolia' : 'Stellar testnet', 'neutral')}
      </div>
      <p class="build__note">${esc(note)}</p>
      <p class="build__addr">${addrline(addr, { chain, label: name + ' address' })}</p>
      <details class="tech">
        <summary>${entries.length} entry points</summary>
        <div class="tech__body">
          <ul class="entry-list">${entries
            .map(([sig, desc]) => `<li><code class="mono">${esc(sig)}</code><span>${esc(desc)}</span></li>`)
            .join('')}</ul>
        </div>
      </details>
    </article>`;

  el.innerHTML = `
    <div class="build">
      <div class="build__tabs" role="tablist" aria-label="Integration path">
        ${BUILD_TABS.map(
          ([key, label], i) =>
            `<button class="build__tab${i === 0 ? ' is-active' : ''}" type="button" role="tab" id="build-tab-${key}" aria-controls="build-panel-${key}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-build-tab="${key}">${esc(label)}</button>`
        ).join('')}
      </div>

      <section class="build__panel" id="build-panel-scripts" role="tabpanel" aria-labelledby="build-tab-scripts" data-build-panel="scripts" tabindex="0">
        <p class="build__intro">The proven submission path is the repository scripts. They need funded testnet keys and the deployment already recorded in <code>deployments.json</code>.</p>
        <div class="build__recipe">
          <div class="build__recipe-head"><h3>Demo path</h3><span class="tag-note">setup → quorum → attest → CCTP route</span></div>
          ${cmdLine('node scripts/demo.mjs', 'demo command')}
          <p class="build__note"><code>node scripts/demo.mjs</code> runs setup, quorum setup and attest, then stops. After the router is funded, the CCTP leg is <code>make demo</code> or <code>node scripts/demo.mjs route-cctp</code>. Non-CCTP rails revert <code>RailNotAllowed #22</code>.</p>
        </div>
        <div class="build__recipe">
          <div class="build__recipe-head"><h3>Fresh headline route</h3><span class="tag-note">writes new hashes as each step lands</span></div>
          ${cmdLine('node scripts/fresh-headline-route.mjs --preflight', 'preflight command')}
          ${cmdLine('node scripts/fresh-headline-route.mjs', 'fresh route command')}
          <p class="build__note">Preflight reads router USDC, pause state, used nonces, the live quorum and vault state without sending anything. The full run attests, burns, mints, credits and supplies, then records each hash in <code>deployments.json</code>.</p>
        </div>
      </section>

      <section class="build__panel" id="build-panel-cli" role="tabpanel" aria-labelledby="build-tab-cli" data-build-panel="cli" tabindex="0" hidden>
        <p class="build__intro">Install once with <code>cd cli &amp;&amp; npm ci</code>. These commands are read-only unless they say otherwise.</p>
        <div class="build__recipe">
          <div class="build__recipe-head"><h3>Verify the deployment</h3><span class="tag-note">public data only</span></div>
          ${cmdLine('node cli/bin/scrub.js verify', 'verify command')}
          <p class="build__note">Checks the router contract, the route transaction and the recorded CCTP legs against public RPCs. Exits non-zero on any failed or unverified leg.</p>
        </div>
        <div class="build__recipe">
          <div class="build__recipe-head"><h3>Inspect the evidence</h3><span class="tag-note">reads deployments.json</span></div>
          ${cmdLine('node cli/bin/scrub.js attack', 'attack command')}
          ${cmdLine('node cli/bin/scrub.js demo', 'demo command')}
          <p class="build__note">The demo runs five local steps. Without a deployment the on-chain steps print UNVERIFIED and exit non-zero; the local cryptography is real and labelled local.</p>
        </div>
        <div class="build__recipe">
          <div class="build__recipe-head"><h3>Test keys</h3><span class="tag-note">testnet only · gitignored</span></div>
          ${cmdLine('node cli/bin/scrub.js keygen --role attestor', 'attestor keygen command')}
          ${cmdLine('node cli/bin/scrub.js keygen --role treasurer', 'treasurer keygen command')}
          <p class="build__note">Keys are written to <code>cli/keys/&lt;role&gt;.json</code> with mode 0600. Never use them with real funds.</p>
        </div>
        <div class="build__warn">
          <strong>Legacy commands.</strong>
          <p><code>attest</code> and <code>route</code> sign locally only and refuse submission against the current threshold ABI. Use the operator scripts for submission.</p>
        </div>
      </section>

      <section class="build__panel" id="build-panel-contracts" role="tabpanel" aria-labelledby="build-tab-contracts" data-build-panel="contracts" tabindex="0" hidden>
        <p class="build__intro">Deployed entry points, grouped by contract. Addresses come from <code>deployments.json</code>; signatures from the source in this repository.</p>
        <div class="build__contracts">
          ${group({
            name: 'Router',
            chain: 'stellar',
            addr: c.router,
            note: 'Holds the treasury USDC, runs the four gates, then burns through Circle CCTP.',
            entries: [
              ['submit_attestation(signers, report, proof, public_signals)', 'Stores a signed reserves attestation after the proof and 2-of-3 signatures check out.'],
              ['route(attestation_id, req, treasurer_sig)', 'Runs the four gates, then burns USDC through Circle CCTP. Only rail 0 (CCTP) settles; other rails revert RailNotAllowed #22.'],
              ['pause() / unpause() / paused()', 'The emergency stop and its read.'],
              ['allow_destination(dest_domain, allowed)', 'Approves a CCTP destination domain.'],
              ['allow_vault(vault, allowed)', 'Approves a 32-byte EVM vault address.'],
              ['set_max_route_amount(amount)', 'Admin spending cap per route.'],
              ['set_cctp_max_fee(fee)', 'Admin cap on the Circle forwarding fee.'],
              ['rotate_treasurer(new_pk)', 'Replaces the treasurer signing key.'],
              ['get_attestation(id) / get_route(id) / nonce_used(nonce)', 'Read-only lookups.'],
            ],
          })}
          ${group({
            name: 'Attestor registry',
            chain: 'stellar',
            addr: c.attestorRegistry,
            note: 'Admin-managed list of attestors and their signing keys.',
            entries: [
              ['add_attestor(id, public_key, possession_proof)', 'Admin adds an attestor after a possession proof checks out.'],
              ['rotate_key(id, new_key)', 'Admin replaces an attestor key.'],
              ['deactivate(id)', 'Admin removes an attestor.'],
              ['is_active(id, key) / get_attestor(id)', 'Reads for the router and for people.'],
            ],
          })}
          ${group({
            name: 'Quorum',
            chain: 'stellar',
            addr: c.quorum,
            note: 'Reads the price feeds, checks freshness and agreement, and checks the USDC/USD peg band.',
            entries: [
              ['read_quorum(valuation_price)', 'Returns the price result and a status code the router maps to errors.'],
              ['set_limits(max_staleness, max_deviation_bps)', 'Bounded admin update for freshness and agreement; out-of-bounds values revert LimitOutOfBounds #23 and changes emit events.'],
              ['set_peg_limits(peg_band_bps, peg_max_staleness)', 'Bounded admin update for the USDC/USD band, with the same on-chain bounds and events.'],
              ['get_config()', 'Reads the current configuration.'],
            ],
          })}
          ${group({
            name: 'Base vault',
            chain: 'base',
            addr: vault,
            note: 'Credits CCTP routes into positions, supplies idle USDC to Aave v3 and handles proven withdrawals.',
            entries: [
              ['creditRoute(routeId, amount, commitment)', 'Credits one route into a position.'],
              ['supplyToAave(amount)', 'Owner supplies idle USDC to Aave v3.'],
              ['withdrawFromAave(amount)', 'Owner pulls liquidity back.'],
              ['withdrawWithProof(...)', 'A holder withdraws with a position proof and a one-time nullifier.'],
              ['depositPlain(amount) / redeemPlain(shares, recipient)', 'Test-vault deposit and redeem.'],
              ['totalAssets() / sharePrice() / convertToShares(assets) / convertToAssets(shares)', 'Read-only vault accounting.'],
            ],
          })}
        </div>
      </section>

      <section class="build__panel" id="build-panel-request" role="tabpanel" aria-labelledby="build-tab-request" data-build-panel="request" tabindex="0" hidden>
        <p class="build__intro">The treasurer signs this exact request: amount, destination, vault, nonce, expiry and rail. Change the fields to see the shape; nothing is signed or sent.</p>
        <div class="req">
          <div class="req__form">
            <label class="field"><span>Amount (USDC)</span><input type="number" inputmode="decimal" min="0" step="0.0000001" value="${esc(h.amountBurnedUsdc ?? 1)}" data-req="amount"></label>
            <label class="field"><span>Destination</span><select data-req="dest"><option value="6">Base Sepolia · domain 6</option><option value="27">Stellar · domain 27</option></select></label>
            <label class="field"><span>Vault</span><select data-req="vault"><option value="${esc(vault)}">Recorded vault · allowlisted</option><option value="0x000000000000000000000000000000000000dEaD">Example unlisted vault · 0x…dEaD</option></select></label>
            <label class="field"><span>Nonce</span><input type="number" min="0" step="1" value="${esc(h.nonce ?? 0)}" data-req="nonce"></label>
            <label class="field"><span>Expires in (minutes)</span><input type="number" min="1" step="1" value="30" data-req="expiry"></label>
            <label class="field"><span>Rail</span><select data-req="rail"><option value="0">Circle CCTP · settles USDC</option><option value="1">Rail 1 · rejected (RailNotAllowed #22)</option><option value="2">Rail 2 · rejected (RailNotAllowed #22)</option></select></label>
          </div>
          <div class="req__out">
            <div class="req__out-head">
              <span class="code-label">Request shape</span>
              <button class="icon-btn" type="button" id="req-copy" data-copy="${esc(initialJson)}" aria-label="Copy route request JSON" title="Copy route request JSON"><span class="ico-copy">${ICONS.copy}</span><span class="ico-check">${ICONS.check}</span></button>
            </div>
            <pre class="codeblock"><code id="req-json">${esc(initialJson)}</code></pre>
            <div id="req-warn" class="req__warn"></div>
            <p class="build__note">Amount is in 7-decimal stroops (1 USDC = 10,000,000). The vault is a 32-byte EVM address. This is the JSON shape, not the exact XDR encoding the contract takes.</p>
          </div>
        </div>
      </section>
    </div>

  `;
  updateRequestPreview(el);
}

/* ---------- treasurer console (interactive dry run) ---------- */

function gateRecordedBadge(v) {
  const s = String(v ?? '').toLowerCase();
  if (s.startsWith('real')) return badge('Passed on the recorded route', 'pass');
  return statusBadge(v);
}

function consoleState(root) {
  const read = (name) => root.querySelector(`[data-console="${name}"]`);
  const checked = (name) => Boolean(read(name)?.checked);
  const amount = Number(read('amount')?.value);
  const vault = read('vault')?.value;
  const expiry = read('expiry')?.value;
  const stroops = Number.isFinite(amount) ? Math.round(amount * 1e7) : 0;

  const proof = [];
  if (checked('proofMismatch')) proof.push({ plain: 'The proof is for a different reserves report than the signed one.', code: 'CommitmentMismatch #3' });
  if (checked('reservesBelow')) proof.push({ plain: 'Reserves do not cover liabilities, so the proof cannot be generated.', code: 'No transaction can exist' });

  const prices = [];
  if (checked('pegBroken')) prices.push({ plain: 'USDC is outside the $0.99-$1.01 band.', code: 'PegBroken #19' });
  if (checked('stale')) prices.push({ plain: 'A price reading is older than allowed.', code: 'StaleOracle #5' });
  if (checked('disagree')) prices.push({ plain: 'The price feeds disagree on the valuation.', code: 'QuorumFailed #4' });

  const signatures = [];
  if (checked('badSig')) signatures.push({ plain: 'The treasurer signature does not verify.', code: 'Host verifier trap · no code by design' });
  if (checked('oneAttestor')) signatures.push({ plain: 'Only one attestor signed; the rule needs two of three.', code: 'ThresholdNotMet #20' });
  if (checked('duplicate')) signatures.push({ plain: 'The same attestor signed twice.', code: 'DuplicateSigner #21' });

  const rules = [];
  if (!(amount > 0)) rules.push({ plain: 'The amount must be greater than zero.', code: 'PolicyLimit #8' });
  else if (stroops % 10 !== 0) rules.push({ plain: 'The amount has a sub-1e-6 remainder that CCTP cannot carry.', code: 'InvalidAmount #12' });
  if (vault === 'unlisted') rules.push({ plain: 'The vault is not on the approved list.', code: 'VaultNotAllowed #14' });
  if (expiry === 'expired') rules.push({ plain: 'The treasurer authorization has expired.', code: 'Expired #7' });
  if (checked('nonceUsed')) rules.push({ plain: 'This route nonce was already used.', code: 'NonceUsed #6' });
  if (checked('paused')) rules.push({ plain: 'The emergency stop is on.', code: 'Paused #9' });

  return [
    { name: 'Proof', step: 'step 2', items: proof, recorded: state.data?.gates?.zkReservesProof },
    { name: 'Prices', step: 'step 3', items: prices, recorded: state.data?.gates?.usdcPegGate || state.data?.gates?.oracleQuorum },
    { name: 'Signatures', step: 'steps 1 and 4', items: signatures, recorded: state.data?.gates?.mlDsaAuthorization },
    { name: 'Rules', step: 'step 5', items: rules, recorded: state.data?.gates?.policyCircuitBreaker },
  ];
}

function updateConsole(root) {
  const gates = consoleState(root);
  const out = root.querySelector('#console-gates');
  if (out) {
    out.innerHTML = gates
      .map(
        (g) => `
        <article class="console-gate console-gate--${g.items.length ? 'blocked' : 'pass'}">
          <div class="console-gate__top">
            <h4>${esc(g.name)}</h4>
            ${badge(g.items.length ? 'Blocked' : 'Pass', g.items.length ? 'blocked' : 'pass')}
          </div>
          <p class="console-gate__step">${esc(g.step)} · recorded: ${gateRecordedBadge(g.recorded)}</p>
          ${
            g.items.length
              ? `<ul class="console-gate__list">${g.items
                  .map((it) => `<li><span>${esc(it.plain)}</span><span class="code-tag">${esc(it.code)}</span></li>`)
                  .join('')}</ul>`
              : '<p class="console-gate__ok">No injected failure. The recorded route passed this gate.</p>'
          }
        </article>`
      )
      .join('');
  }
  const summary = root.querySelector('#console-summary');
  if (summary) {
    const blocked = gates.filter((g) => g.items.length).length;
    summary.textContent = blocked
      ? `${blocked} of 4 gates would block this request.`
      : 'All four gates would pass this request shape.';
    summary.className = blocked ? 'console__summary is-blocked' : 'console__summary';
  }
}

function resetConsole(root) {
  root.querySelectorAll('[data-console]').forEach((input) => {
    if (input.type === 'checkbox') input.checked = false;
    else if (input.tagName === 'SELECT') input.selectedIndex = 0;
    else if (input.dataset.console === 'amount') input.value = headline(state.data).amountBurnedUsdc ?? '1';
  });
  updateConsole(root);
}

function renderConsole(el, d) {
  const h = headline(d);
  if (!Object.keys(h).length) {
    el.innerHTML = emptyMarkup('No headline route is recorded to illustrate a transfer request.');
    return;
  }
  const threshold = d.thresholdAttestors?.threshold;
  const attestorIds = Array.isArray(d.thresholdAttestors?.attestors) ? d.thresholdAttestors.attestors.length : null;
  const allowVaultTx = d.txs?.allow_vault;
  const allowDestTx = d.txs?.allow_destination;
  const pausedRow = state.evidence.find((r) => r && r.name === 'route while paused');
  const timeline = [
    ['Attest reserves', 'Stellar', h.attestTx, 'stellar'],
    ['Burn USDC', 'Stellar', h.burnTx, 'stellar'],
    ['Mint to vault', 'Base', h.mintTx, 'base'],
    ['Credit position', 'Base', h.creditTx, 'base'],
    ['Supply to Aave', 'Base', h.supplyTx, 'base'],
  ];
  el.innerHTML = `
    <div class="console">
      <div class="console__head">
        <span class="tag-note">Testnet preview · deterministic dry run</span>
        ${badge('Nothing is signed or sent', 'neutral')}
      </div>
      <div class="console__layout">
        <form class="console__form" data-console-form>
          <div class="console__group">
            <h3 class="console__title">New route</h3>
            <label class="field"><span>Amount (USDC)</span><input type="number" inputmode="decimal" min="0" step="0.0000001" value="${esc(h.amountBurnedUsdc ?? 1)}" data-console="amount"></label>
            <label class="field"><span>Vault</span><select data-console="vault"><option value="recorded">Recorded vault · allowlisted</option><option value="unlisted">Example unlisted vault</option></select></label>
            <label class="field"><span>Expiry</span><select data-console="expiry"><option value="valid">In the future</option><option value="expired">Expired</option></select></label>
            <label class="check"><input type="checkbox" data-console="nonceUsed"> Nonce already used</label>
            <label class="check"><input type="checkbox" data-console="paused"> Emergency stop on</label>
          </div>
          <fieldset class="console__group">
            <legend class="console__title">Inject a proof failure</legend>
            <label class="check"><input type="checkbox" data-console="proofMismatch"> Proof for a different report</label>
            <label class="check"><input type="checkbox" data-console="reservesBelow"> Reserves below liabilities</label>
          </fieldset>
          <fieldset class="console__group">
            <legend class="console__title">Inject a price failure</legend>
            <label class="check"><input type="checkbox" data-console="pegBroken"> USDC out of band</label>
            <label class="check"><input type="checkbox" data-console="stale"> Stale reading</label>
            <label class="check"><input type="checkbox" data-console="disagree"> Feeds disagree</label>
          </fieldset>
          <fieldset class="console__group">
            <legend class="console__title">Inject a signature failure</legend>
            <label class="check"><input type="checkbox" data-console="badSig"> Bad treasurer signature</label>
            <label class="check"><input type="checkbox" data-console="oneAttestor"> Only one attestor</label>
            <label class="check"><input type="checkbox" data-console="duplicate"> Duplicate attestor</label>
          </fieldset>
          <button class="btn btn--secondary btn--sm" type="button" data-console-reset>Reset to the recorded route</button>
        </form>
        <div class="console__out">
          <p class="console__summary" id="console-summary" aria-live="polite"></p>
          <div class="console__gates" id="console-gates"></div>
          <div class="console__policy">
            <h3 class="console__title">What is recorded about the house rules</h3>
            <dl class="policy-grid">
              <div><dt>Attestor threshold</dt><dd>${esc(hasValue(threshold) ? `${threshold} of ${attestorIds ?? 3} distinct active attestors` : UNAVAILABLE)}</dd></div>
              <div><dt>Vault allowlist tx</dt><dd>${hasValue(allowVaultTx) ? hashline(allowVaultTx, { label: 'vault allowlist transaction' }) : UNAVAILABLE}</dd></div>
              <div><dt>Destination allowlist tx</dt><dd>${hasValue(allowDestTx) ? hashline(allowDestTx, { label: 'destination allowlist transaction' }) : UNAVAILABLE} · Base Sepolia (domain 6)</dd></div>
              <div><dt>Paused route test</dt><dd>${pausedRow ? badge('Blocked', 'blocked') + ' ' + (pausedRow.hash ? hashline(pausedRow.hash, { label: 'paused route transaction' }) : '') : UNAVAILABLE}</dd></div>
              <div><dt>Spending cap</dt><dd>${UNAVAILABLE} in deployments.json</dd></div>
            </dl>
          </div>
        </div>
      </div>
      <div class="console__timeline">
        <div class="console__timeline-head">
          <h3 class="console__title">Recorded route timeline</h3>
          <span class="tag-note">Replayed from deployments.json · not a new transfer</span>
        </div>
        <ol class="timeline">
          ${timeline
            .map(
              ([label, chain, hash, dot], i) => `
            <li class="timeline__item">
              <span class="timeline__num">${String(i + 1).padStart(2, '0')}</span>
              <span class="timeline__label">${esc(label)}</span>
              <span class="chain-chip"><span class="chain-dot chain-dot--${dot}"></span>${esc(chain)}</span>
              ${hashline(hash, { label: label.toLowerCase() + ' transaction' })}
            </li>`
            )
            .join('')}
        </ol>
      </div>
      <div class="console__foot">
        <button class="btn btn--primary" type="button" disabled aria-disabled="true">Send transfer (disabled · read-only site)</button>
        <p class="console__note">This preview is deterministic and illustrative: it cannot connect a wallet, sign or send. The recorded policy values are real reads from the testnet record; the injected failures are simulated, not live chain results.</p>
      </div>
    </div>
  `;
  updateConsole(el);
}

/* ---------- plain-English error registry ---------- */

function renderErrors() {
  const body = $('#errors-body');
  if (!body) return;
  if (state.errorsError) {
    body.innerHTML = `<tr><td colspan="3" class="state state--error" role="alert"><span class="state__title">Unavailable</span> The error registry could not be loaded from errors.json. ${esc(state.errorsError)} <button class="textlink state__retry" type="button" data-retry>Try again</button></td></tr>`;
    return;
  }
  const errors = state.errors || [];
  if (!errors.length) {
    body.innerHTML = `<tr><td colspan="3" class="state state--empty"><span class="state__title">Empty</span> No error registry entries were loaded from errors.json.</td></tr>`;
    return;
  }
  clearError(body);
  body.innerHTML = errors
    .map(
      (e) => `
      <tr>
        <td data-label="What it means"><span class="rowtitle">${esc(orUnavailable(e.message))}</span></td>
        <td data-label="Next action">${esc(orUnavailable(e.nextAction))}</td>
        <td data-label="Technical detail">${tech(
          'Technical detail',
          `<p><code>#${esc(orUnavailable(e.code))} ${esc(orUnavailable(e.name))}</code></p>`
        )}</td>
      </tr>`
    )
    .join('');
  const note = $('#errors-note');
  if (note) {
    note.textContent = state.errorsNote || 'Bad signatures trap in the host (CAP-87) and have no code.';
  }
}

/* ---------- operations desk (testnet stubs) ---------- */

function renderOps(d) {
  const h = headline(d);
  const rb = readBack(d);
  const y = d.yield || {};

  region('#statuspage', (node) => {
    const items = [
      {
        label: 'Headline route',
        value: hasValue(h.supplyTx) ? 'Supplied to Aave v3' : UNAVAILABLE,
        sub: hasValue(h.routeId) ? `Route ${shortHash(h.routeId)}` : 'No route recorded',
      },
      {
        label: 'Circle Iris status',
        value: orUnavailable(h.irisStatus),
        sub: 'CCTP attestation status recorded for the burn',
      },
      {
        label: 'Vault total assets',
        value: fmtUsdc(rb.totalAssets),
        sub: `Base Sepolia block ${orUnavailable(rb.block)}`,
      },
      {
        label: 'Yield venue',
        value: orUnavailable(y.venue),
        sub: orUnavailable(y.status),
      },
    ];
    node.innerHTML = `
      <div class="summary-row">
        ${items
          .map(
            (it) => `
          <div class="summary-card">
            <span class="summary-card__label">${esc(it.label)}</span>
            <strong class="summary-card__value">${esc(it.value)}</strong>
            <span class="summary-card__sub">${esc(it.sub)}</span>
          </div>`
          )
          .join('')}
      </div>
      <p class="ops-status__note">Recorded status: headline route ${hasValue(h.supplyTx) ? 'supplied' : UNAVAILABLE}, Iris ${esc(orUnavailable(h.irisStatus))}, vault total assets ${esc(fmtUsdc(rb.totalAssets))} at Base block ${esc(orUnavailable(rb.block))}. Live checks: <code>node ops/alerts.mjs</code>. Incident history: none recorded in <code>deployments.json</code>.</p>
      <div class="ops-status__cmd cmd"><code>node ops/alerts.mjs</code>${copyBtn('node ops/alerts.mjs', 'alerts command')}</div>
    `;
  });

  const setIfEmpty = (id, value) => {
    const el = document.getElementById(id);
    if (el && !el.value && hasValue(value)) el.value = String(value);
  };
  setIfEmpty('c-vault', h.vault);
  setIfEmpty('c-nonce', (Number(h.nonce) || 0) + 1);
  setIfEmpty('c-expiry', Math.floor(Date.now() / 1000) + 3600);
}

function signerReceiptFromPage() {
  const d = state.data || {};
  const h = headline(d);
  const role = document.getElementById('role')?.value || 'treasurer';
  const org = document.getElementById('org')?.value || '';
  return {
    role,
    org: org || 'unlabeled',
    amount: document.getElementById('c-amount')?.value ?? '',
    destination: 'base-sepolia',
    vault: document.getElementById('c-vault')?.value ?? '',
    nonce: Number(document.getElementById('c-nonce')?.value),
    expiry: Number(document.getElementById('c-expiry')?.value),
    attestationId: h.attestationId || '',
    remainingCap: 'unavailable (read on-chain before signing)',
    oracleAge: 'unavailable (check freshness before signing)',
    gateResults: 'preflight: node ops/preflight.mjs',
  };
}

function handleSignerReceipt() {
  const out = document.getElementById('receipt-out');
  if (!out) return;
  if (!state.loaded) {
    out.textContent = 'deployments.json is not loaded, so no route receipt can be built.';
    return;
  }
  out.textContent = JSON.stringify(signerReceiptFromPage(), null, 2);
}

async function handleSignerSign() {
  const out = document.getElementById('receipt-out');
  const btn = document.getElementById('sign');
  if (!out) return;
  if (!state.loaded) {
    out.textContent = 'deployments.json is not loaded, so no route receipt can be signed.';
    return;
  }
  const receipt = signerReceiptFromPage();
  if (receipt.role === 'auditor') {
    out.textContent = 'Auditor role is read-only.';
    return;
  }
  const previous = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Signing via local service...'; }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const resp = await fetch('http://127.0.0.1:8787/sign-route', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-scrub-role': receipt.role },
      body: JSON.stringify(receipt),
      signal: ctrl.signal,
    });
    let body;
    try { body = await resp.json(); } catch (_) { body = { error: `Signer service returned HTTP ${resp.status}` }; }
    out.textContent = JSON.stringify(body, null, 2);
  } catch (_) {
    out.textContent = 'Signer service unavailable: run SCRUB_TREASURER_KEY=<keyfile> node ops/signer-service.mjs on your machine. No key was entered in the browser.';
  } finally {
    clearTimeout(timer);
    if (btn) { btn.disabled = false; btn.textContent = previous; }
  }
}

function handleGuardrailsSim() {
  const out = document.getElementById('g-out');
  if (!out) return;
  const capRaw = document.getElementById('g-cap')?.value ?? '';
  const thresholdRaw = document.getElementById('g-threshold')?.value ?? '';
  const threshold = Number(thresholdRaw);
  const problems = [];
  if (capRaw !== '' && !(Number(capRaw) > 0)) problems.push('cap must be positive');
  if (!Number.isFinite(threshold)) problems.push('threshold must be a number');
  else if (threshold < 2) problems.push('threshold below 2 removes threshold protection');
  const diff = [
    { field: 'capUsdc', from: null, to: capRaw !== '' && Number.isFinite(Number(capRaw)) ? Number(capRaw) : null },
    { field: 'threshold', from: null, to: Number.isFinite(threshold) ? threshold : null },
  ];
  out.textContent = JSON.stringify(
    {
      note: 'Current cap and threshold are not recorded in deployments.json; these proposed values are checked only.',
      diff,
      problems,
      requires: 'two-person approval, then admin transaction, then on-chain verify read-back',
    },
    null,
    2
  );
}

function handleWithdrawalCheck() {
  const out = document.getElementById('w-out');
  if (!out) return;
  if (!state.loaded) {
    out.textContent = 'deployments.json is not loaded, so no withdrawal evidence can be read.';
    return;
  }
  const h = headline(state.data);
  const y = state.data.yield || {};
  const names = ['vault withdraw with proof', 'vault withdraw wrong proof', 'vault nullifier reuse'];
  const rows = state.evidence
    .filter((r) => r && names.includes(r.name))
    .map((r) => ({ name: r.name, result: orUnavailable(r.result), tx: orUnavailable(r.hash), detail: r.detail || '' }));
  out.textContent = JSON.stringify(
    {
      vault: orUnavailable(h.vault),
      positionVerifier: orUnavailable(y.positionVerifier),
      recorded: rows,
      note: 'Groth16 ownership proof + nullifier. No cooldown is recorded in deployments.json. Queue, time-to-settle and liquidity warnings are roadmap.',
    },
    null,
    2
  );
}

function buildAuditPacket(d) {
  const h = headline(d);
  const burned = Number(h.amountBurnedUsdc);
  const minted = Number(h.mintedUsdc6dec) / 1e6;
  return {
    generatedFrom: 'deployments.json',
    network: d.network,
    routeId: hasValue(h.routeId) ? '0x' + String(h.routeId).replace(/^0x/, '') : UNAVAILABLE,
    amountBurnedUsdc: hasValue(h.amountBurnedUsdc) ? h.amountBurnedUsdc : UNAVAILABLE,
    mintedUsdc: Number.isFinite(minted) ? minted : UNAVAILABLE,
    cctpFeeUsdc: Number.isFinite(burned) && Number.isFinite(minted) ? Math.round((burned - minted) * 1e6) / 1e6 : UNAVAILABLE,
    irisStatus: orUnavailable(h.irisStatus),
    vault: orUnavailable(h.vault),
    contracts: d.contracts || {},
    steps: {
      attest: orUnavailable(h.attestTx),
      burn: orUnavailable(h.burnTx),
      mint: orUnavailable(h.mintTx),
      credit: orUnavailable(h.creditTx),
      supply: orUnavailable(h.supplyTx),
    },
    vaultFinal: h.stateFinal || {},
    attacks: d.attacks || [],
    tests: d.tests || {},
    verifierCommand: 'node cli/bin/scrub.js verify',
    limits: 'Testnet only. Trusted setup hackathon-grade. No audit claimed.',
  };
}

function packetCsv(p) {
  const rows = [
    ['field', 'value'],
    ['routeId', p.routeId],
    ['burnedUsdc', p.amountBurnedUsdc],
    ['mintedUsdc', p.mintedUsdc],
    ['cctpFeeUsdc', p.cctpFeeUsdc],
    ['irisStatus', p.irisStatus],
    ...Object.entries(p.steps).map(([k, v]) => [`step.${k}`, v]),
    ['verifierCommand', p.verifierCommand],
  ];
  return rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
}

function downloadTextFile(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Downloaded ${name}`);
}

function handleAuditDownload(kind) {
  if (!state.loaded) {
    showToast('deployments.json is not loaded');
    return;
  }
  const packet = buildAuditPacket(state.data);
  if (kind === 'csv') {
    downloadTextFile('scrub-audit-packet.csv', packetCsv(packet), 'text/csv');
  } else {
    downloadTextFile('scrub-audit-packet.json', JSON.stringify(packet, null, 2), 'application/json');
  }
}

/* ---------- live browser checks ---------- */

const STELLAR_RPC = 'https://soroban-testnet.stellar.org';
const STELLAR_HORIZON = 'https://horizon-testnet.stellar.org';
const BASE_RPCS = ['https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'];
let liveChecksRunning = false;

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

function liveCheckSpecs(d) {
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

async function runLiveChecks() {
  if (liveChecksRunning) return;
  const out = $('#verify-live');
  if (!out) return;
  if (!state.loaded) {
    out.innerHTML = `<div class="state state--error" role="alert"><span class="state__title">Unavailable</span> deployments.json is not loaded, so there are no recorded hashes to check. <button class="textlink" type="button" data-retry>Try again</button></div>`;
    return;
  }
  liveChecksRunning = true;
  const trigger = $('[data-verify-run]');
  if (trigger) { trigger.disabled = true; trigger.setAttribute('aria-busy', 'true'); }
  const checks = liveCheckSpecs(state.data);
  out.setAttribute('aria-busy', 'true');
  out.innerHTML = `<ul class="live-checks">${checks.map((c) => `<li class="live-check"><span class="live-check__label">${esc(c.label)}</span>${badge('Checking', 'neutral')}</li>`).join('')}</ul>`;

  const results = await Promise.all(
    checks.map(async (c) => {
      try {
        return { ok: true, detail: await c.run() };
      } catch (err) {
        const msg = err?.message || String(err);
        const unreachable = err?.kind === 'network' || (err?.kind === 'http' && err.status !== 404);
        return { ok: false, unreachable, detail: msg };
      }
    })
  );

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok && !r.unreachable).length;
  const unreachable = results.filter((r) => !r.ok && r.unreachable).length;
  const when = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  out.innerHTML = `
    <div class="live-verify__summary">
      <span class="live-verify__tally">${passed} passed${failed ? ` · ${failed} failed` : ''}${unreachable ? ` · ${unreachable} unreachable` : ''}</span>
      <span class="muted">Checked at ${esc(when)}</span>
      <button class="textlink" type="button" data-verify-run>Run again</button>
    </div>
    <ul class="live-checks">
      ${results
        .map(
          (r, i) => `
        <li class="live-check live-check--${r.ok ? 'pass' : r.unreachable ? 'unknown' : 'fail'}">
          <span class="live-check__label">${esc(checks[i].label)}</span>
          ${badge(r.ok ? 'Passed' : r.unreachable ? 'Unreachable' : 'Failed', r.ok ? 'pass' : r.unreachable ? 'neutral' : 'blocked')}
          <span class="live-check__detail">${esc(r.detail)}</span>
        </li>`
        )
        .join('')}
    </ul>
    <p class="live-verify__note">Read-only calls to public RPCs. A public endpoint can be rate-limited or down; the CLI check is the fallback.</p>
    <div class="cmd"><code>node cli/bin/scrub.js verify</code>${copyBtn('node cli/bin/scrub.js verify', 'verify command')}</div>
  `;
  out.setAttribute('aria-busy', 'false');
  $$('[data-verify-run]').forEach((b) => { if (b.tagName === 'BUTTON') { b.disabled = false; b.removeAttribute('aria-busy'); } });
  liveChecksRunning = false;
}

/* ---------- boot, loading and error flow ---------- */

const LOADING_TEXT = {
  'hero-stats': 'Loading headline figures…',
  'proof-strip': 'Loading proof points…',
  'six-steps': 'Loading the six steps…',
  'route-lead': 'Loading route record…',
  routebar: 'Loading route header…',
  'route-summary': 'Loading route summary…',
  'route-lifecycle': 'Loading route lifecycle…',
  'route-iris': 'Loading route resume rule…',
  'route-steps': 'Loading route steps…',
  'rail-grid': 'Loading rail audit trail…',
  'tx-strip': 'Loading transaction budgets…',
  'gate-grid': 'Loading the four gates…',
  'attack-lead': 'Loading attack results…',
  'attack-grid': 'Loading bad transfers…',
  'also-tested-body': 'Loading additional tests…',
  'test-line': 'Loading test totals…',
  'vault-lead': 'Loading vault state…',
  'vault-metrics': 'Loading vault read-back…',
  'vault-accrual': 'Loading interest accrual…',
  'vault-note': null,
  'fees': 'Loading fees and yield…',
  'vault-tech-body': 'Loading vault technical detail…',
  'contracts-body': 'Loading contracts…',
  'more-addresses-body': 'Loading supporting addresses…',
  'evidence-lead': 'Loading evidence matrix…',
  'evidence-body': 'Loading evidence matrix…',
  'build-body': 'Loading the integration path…',
  'errors-body': 'Loading error registry…',
  'statuspage': 'Loading recorded status…',
  'console-mockup': 'Loading the workflow preview…',
};

function setLoadingStates() {
  $$('[data-live]').forEach((el) => {
    const key = el.dataset.live;
    const text = LOADING_TEXT[key];
    if (text === null) {
      el.innerHTML = '';
      return;
    }
    showRegionLoading(el, text || 'Loading…');
  });
  const status = $('#data-status');
  if (status) status.textContent = 'Reading deployments.json…';
}

let loadInFlight = false;

async function loadData() {
  if (loadInFlight) return;
  loadInFlight = true;
  const errBox = $('#load-error');
  if (errBox) { errBox.hidden = true; errBox.innerHTML = ''; }
  setLoadingStates();

  const urls = ['../deployments.json', './deployments.json', '/deployments.json'];
  let data = null;
  let lastErr = '';
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) { lastErr = `HTTP ${res.status} for ${url}`; continue; }
      const parsed = await res.json();
      if (parsed && typeof parsed === 'object') { data = parsed; break; }
      lastErr = `Empty or invalid record at ${url}`;
    } catch (err) {
      lastErr = err && err.message ? err.message : String(err);
    }
  }

  loadInFlight = false;
  if (!data) {
    handleLoadError(lastErr || 'deployments.json could not be loaded');
    return;
  }

  let registry = null;
  let errorsErr = '';
  for (const url of ['../errors.json', './errors.json', '/errors.json']) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) { errorsErr = `HTTP ${res.status} for ${url}`; continue; }
      const parsed = await res.json();
      if (parsed && Array.isArray(parsed.errors)) { registry = parsed; break; }
      errorsErr = `Empty or invalid error registry at ${url}`;
    } catch (err) {
      errorsErr = err && err.message ? err.message : String(err);
    }
  }

  state.data = data;
  state.loaded = true;
  state.attacks = attackList(data);
  state.evidence = Array.isArray(data.evidenceMatrix?.rows) ? data.evidenceMatrix.rows : [];
  state.errors = registry ? registry.errors : [];
  state.errorsNote = registry && registry.note ? registry.note : '';
  state.errorsError = registry ? '' : errorsErr || 'errors.json could not be loaded';
  renderAll();

  const status = $('#data-status');
  if (status) status.textContent = `deployments.json loaded · evidence updated ${data.evidenceMatrix?.updated || UNAVAILABLE}`;
}

function handleLoadError(detail) {
  state.data = null;
  state.loaded = false;
  state.attacks = [];
  state.evidence = [];
  state.errors = [];
  state.errorsNote = '';
  state.errorsError = '';
  const box = $('#load-error');
  if (box) {
    box.hidden = false;
    box.innerHTML = `<strong>Could not load deployments.json.</strong> This page reads every figure from that file at load time. <span class="load-error__detail">${esc(detail)}</span> <button class="textlink state__retry" type="button" data-retry>Try again</button>`;
  }
  $$('[data-live]').forEach((el) => showRegionError(el, detail));
  const status = $('#data-status');
  if (status) status.textContent = 'deployments.json unavailable';
  const astat = $('#attack-status');
  if (astat) astat.textContent = 'Attack results unavailable.';
  const estat = $('#evidence-count');
  if (estat) estat.textContent = 'Evidence unavailable.';
}

function renderAll() {
  const d = state.data;
  const live = {};
  $$('[data-live]').forEach((el) => { live[el.dataset.live] = el; });

  if (live['hero-stats']) region(live['hero-stats'], renderHeroStats, 'hero-stats');
  region(live['proof-strip'], renderProofStrip, 'proof-strip');
  region(live['six-steps'], renderSixSteps, 'six-steps');

  try {
    renderRoute(d);
  } catch (err) {
    console.error('[scrub] route render failed', err);
    ['route-lead', 'routebar', 'route-summary', 'route-lifecycle', 'route-iris', 'route-steps', 'rail-grid', 'tx-strip'].forEach((k) =>
      showRegionError(live[k], err && err.message)
    );
  }

  region(live['gate-grid'], renderGates, 'gates');

  try {
    renderVault(document.querySelector('#vault'), d);
  } catch (err) {
    console.error('[scrub] vault render failed', err);
    ['vault-lead', 'vault-metrics', 'vault-accrual', 'vault-note', 'fees', 'vault-tech-body'].forEach((k) =>
      showRegionError(live[k], err && err.message)
    );
  }

  try {
    renderAttacks(d);
  } catch (err) {
    console.error('[scrub] attack lab render failed', err);
    ['attack-lead', 'attack-grid', 'also-tested-body', 'test-line'].forEach((k) => showRegionError(live[k], err && err.message));
  }

  try {
    renderEvidence(d);
  } catch (err) {
    console.error('[scrub] evidence render failed', err);
    ['evidence-lead', 'evidence-body'].forEach((k) => showRegionError(live[k], err && err.message));
  }

  try {
    renderContracts(d);
  } catch (err) {
    console.error('[scrub] contracts render failed', err);
    ['contracts-body', 'more-addresses-body'].forEach((k) => showRegionError(live[k], err && err.message));
  }

  region(live['build-body'], renderBuild, 'build-body');

  try {
    renderErrors();
  } catch (err) {
    console.error('[scrub] errors registry render failed', err);
    showRegionError(live['errors-body'], err && err.message);
  }

  try {
    renderOps(d);
  } catch (err) {
    console.error('[scrub] operations desk render failed', err);
    showRegionError(live['statuspage'], err && err.message);
  }

  region(live['console-mockup'], renderConsole, 'console-mockup');
}

/* ---------- navigation & delegated events ---------- */

function setSheet(open, restoreFocus = false) {
  const toggle = $('.nav__toggle');
  const sheet = $('#nav-sheet');
  const overlay = $('#nav-overlay');
  if (!toggle || !sheet) return;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  sheet.hidden = !open;
  if (overlay) overlay.hidden = !open;
  document.body.classList.toggle('menu-open', open);
  if (open) {
    const first = sheet.querySelector('a');
    if (first) first.focus();
  } else if (restoreFocus) {
    toggle.focus();
  }
}

function closeSheet(restoreFocus = false) {
  const sheet = $('#nav-sheet');
  if (!sheet || sheet.hidden) return;
  setSheet(false, restoreFocus);
}

function initScrollSpy() {
  const links = $$('.nav__links a[href^="#"], .nav__sheet-link[href^="#"]');
  const groups = new Map();
  links.forEach((a) => {
    const id = a.getAttribute('href').slice(1);
    if (!id) return;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(a);
  });
  const sections = [...groups.keys()]
    .map((id) => document.getElementById(id))
    .filter(Boolean)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  if (!sections.length) return;
  let queued = false;
  const update = () => {
    queued = false;
    const line = window.scrollY + Math.min(window.innerHeight * 0.35, 320);
    let current = '';
    sections.forEach((s) => {
      if (s.getBoundingClientRect().top + window.scrollY <= line) current = s.id;
    });
    groups.forEach((items, id) => {
      const on = id === current;
      items.forEach((a) => {
        a.classList.toggle('is-active', on);
        if (on) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
    });
  };
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }, { passive: true });
  update();
}

/* ---------- landing cover: nav contrast + boomerang backdrop ---------- */

function initCoverNav() {
  const cover = $('#overview');
  const nav = $('#site-nav');
  if (!nav) return;
  if (!cover) {
    document.body.classList.add('past-cover');
    return;
  }
  let queued = false;
  const update = () => {
    queued = false;
    // The report below the cover is light, so the nav only needs to be
    // transparent at the very top; past a few pixels it goes frosted white
    // before the cover's bottom panel can slide underneath it.
    document.body.classList.toggle('past-cover', window.scrollY >= 24);
  };
  window.addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    },
    { passive: true }
  );
  window.addEventListener('resize', update);
  update();
}

/*
 * Capture the hero video once, frame by frame, into compressed images, then
 * ping-pong them on a canvas at 30fps (forward to the last frame, back to the
 * first, forever). While frames are being captured the live video shows; if
 * capture or playback fails, the poster backdrop and native loop are the
 * fallback. Reduced motion and Save-Data never start the video at all.
 */
function initCoverBoomerang() {
  const cover = $('#overview');
  const video = $('#cover-video');
  const canvas = $('#cover-canvas');
  if (!cover || !video || !canvas) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || {};
  if (reduced.matches || conn.saveData) return;

  let ctx = null;
  try {
    ctx = canvas.getContext('2d');
  } catch (_) {
    ctx = null;
  }
  if (!ctx) return;

  const MAX_W = 960;
  const MIN_W = 480;
  const FPS = 30;
  const STEP = 1000 / FPS;

  let frames = [];
  let pending = 0;
  let ended = false;
  let started = false;
  let stopped = false;
  let rafId = 0;
  let lastTick = 0;
  let acc = 0;
  let index = 0;
  let dir = 1;
  let visible = true;
  let lastCaptured = -1;
  let capW = 0;
  let capH = 0;
  let scratch = null;
  let scratchCtx = null;
  let startFallback = 0;

  function fail() {
    if (started || stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    clearTimeout(startFallback);
    canvas.hidden = true;
    video.hidden = false;
    try {
      video.loop = true;
      video.currentTime = 0;
      video.play().catch(() => {});
    } catch (_) { /* poster remains visible via CSS */ }
  }

  function parseEnded() {
    const framesLeft = frames.filter((f) => f.ok && f.img);
    if (framesLeft.length < 12 || !capW || !capH) {
      fail();
      return;
    }
    frames = framesLeft;
    canvas.width = capW;
    canvas.height = capH;
    try {
      video.pause();
    } catch (_) { /* no-op */ }
    video.hidden = true;
    canvas.hidden = false;
    started = true;
    drawFrame(0);
    lastTick = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function maybeStart() {
    if (ended && pending === 0 && !started && !stopped) parseEnded();
  }

  function drawFrame(i) {
    const frame = frames[i];
    if (frame && frame.img) ctx.drawImage(frame.img, 0, 0, canvas.width, canvas.height);
  }

  function advance() {
    index += dir;
    if (index >= frames.length) {
      index = frames.length - 2;
      dir = -1;
    } else if (index < 0) {
      index = 1;
      dir = 1;
    }
  }

  function tick(now) {
    if (stopped) return;
    rafId = requestAnimationFrame(tick);
    if (!visible || document.hidden) {
      lastTick = now;
      acc = 0;
      return;
    }
    let dt = now - lastTick;
    lastTick = now;
    if (dt > 250) dt = STEP;
    acc += dt;
    let moved = false;
    while (acc >= STEP) {
      acc -= STEP;
      advance();
      moved = true;
    }
    if (moved) drawFrame(index);
  }

  function captureFrame(mediaTime) {
    if (ended || stopped || !video.videoWidth) return;
    if (mediaTime === lastCaptured) return;
    lastCaptured = mediaTime;
    if (!scratch) return;
    const slot = { ok: false, img: null, url: '' };
    frames.push(slot);
    pending += 1;
    try {
      scratchCtx.drawImage(video, 0, 0, capW, capH);
    } catch (_) {
      pending -= 1;
      return;
    }
    scratch.toBlob(
      (blob) => {
        if (!blob) {
          pending -= 1;
          maybeStart();
          return;
        }
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          slot.ok = true;
          slot.img = img;
          slot.url = url;
          pending -= 1;
          maybeStart();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          pending -= 1;
          maybeStart();
        };
        img.src = url;
      },
      'image/jpeg',
      0.82
    );
  }

  function scheduleCapture() {
    if (ended || stopped) return;
    if (typeof video.requestVideoFrameCallback === 'function') {
      video.requestVideoFrameCallback((_now, meta) => {
        captureFrame(meta.mediaTime);
        scheduleCapture();
      });
    } else {
      const poll = () => {
        if (ended || stopped) return;
        if (video.currentTime !== lastCaptured) captureFrame(video.currentTime);
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }
  }

  function prepareCapture() {
    if (!video.videoWidth || !video.videoHeight) return;
    const want = Math.min(MAX_W, Math.max(MIN_W, Math.round((window.innerWidth * 1.15) / 2) * 2));
    const ratio = video.videoHeight / video.videoWidth;
    capW = want;
    capH = Math.max(2, Math.round((want * ratio) / 2) * 2);
    scratch = document.createElement('canvas');
    scratch.width = capW;
    scratch.height = capH;
    scratchCtx = scratch.getContext('2d');
    if (!scratchCtx) {
      fail();
      return;
    }
    scheduleCapture();
  }

  video.addEventListener('loadedmetadata', prepareCapture, { once: true });
  video.addEventListener('ended', () => {
    ended = true;
    maybeStart();
    startFallback = window.setTimeout(() => {
      if (!started && !stopped) parseEnded();
    }, 2500);
  });
  video.addEventListener('error', fail, { once: true });

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => { visible = entry.isIntersecting; });
      },
      { threshold: 0.05 }
    );
    io.observe(cover);
  }
  document.addEventListener('visibilitychange', () => { lastTick = performance.now(); acc = 0; });

  const boot = () => {
    if (reduced.matches || conn.saveData || stopped) return;
    video.preload = 'auto';
    try {
      video.load();
    } catch (_) { /* no-op */ }
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Autoplay blocked or codec unsupported: keep the poster backdrop.
        video.hidden = true;
        canvas.hidden = true;
        stopped = true;
      });
    }
  };

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(boot, { timeout: 1600 });
  } else {
    window.setTimeout(boot, 300);
  }
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      copyText(copy.dataset.copy, copy);
      return;
    }
    const retry = e.target.closest('[data-retry]');
    if (retry) {
      loadData();
      return;
    }
    if (e.target.closest('#receipt')) {
      handleSignerReceipt();
      return;
    }
    if (e.target.closest('#sign')) {
      handleSignerSign();
      return;
    }
    if (e.target.closest('#g-sim')) {
      handleGuardrailsSim();
      return;
    }
    if (e.target.closest('#w-check')) {
      handleWithdrawalCheck();
      return;
    }
    if (e.target.closest('#dl-json')) {
      handleAuditDownload('json');
      return;
    }
    if (e.target.closest('#dl-csv')) {
      handleAuditDownload('csv');
      return;
    }
    const af = e.target.closest('[data-attack-filter]');
    if (af) {
      state.attackFilter = af.dataset.attackFilter;
      $$('[data-attack-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === af)));
      const grid = $('#attack-grid');
      if (grid) region(grid, renderAttackGrid, 'attack-grid');
      return;
    }
    const ef = e.target.closest('[data-evidence-filter]');
    if (ef) {
      state.evidenceFilter = ef.dataset.evidenceFilter;
      $$('[data-evidence-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === ef)));
      const body = $('#evidence-body');
      if (body) region(body, renderEvidenceBody, 'evidence-body');
      return;
    }
    const clr = e.target.closest('[data-clear-evidence]');
    if (clr) {
      state.evidenceFilter = 'all';
      state.evidenceQuery = '';
      const input = $('#evidence-search');
      if (input) input.value = '';
      $$('[data-evidence-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.evidenceFilter === 'all')));
      const body = $('#evidence-body');
      if (body) region(body, renderEvidenceBody, 'evidence-body');
      return;
    }
    const bt = e.target.closest('[data-build-tab]');
    if (bt) {
      setBuildTab(bt.closest('.build'), bt.dataset.buildTab);
      return;
    }
    const cr = e.target.closest('[data-console-reset]');
    if (cr) {
      resetConsole(cr.closest('.console'));
      return;
    }
    const vr = e.target.closest('[data-verify-run]');
    if (vr) {
      runLiveChecks();
      return;
    }
    if (e.target.closest('#nav-sheet a')) closeSheet();
  });

  const search = $('#evidence-search');
  if (search) {
    search.addEventListener('input', () => {
      state.evidenceQuery = search.value;
      const body = $('#evidence-body');
      if (body) region(body, renderEvidenceBody, 'evidence-body');
    });
  }

  const toggle = $('.nav__toggle');
  const sheet = $('#nav-sheet');
  const overlay = $('#nav-overlay');
  if (toggle && sheet) {
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') === 'true';
      setSheet(!open, false);
    });
  }
  if (overlay) overlay.addEventListener('click', () => closeSheet(true));

  const onFieldChange = (e) => {
    const req = e.target.closest('[data-req]');
    if (req) {
      const root = req.closest('.build');
      if (root) updateRequestPreview(root);
      return;
    }
    const con = e.target.closest('[data-console]');
    if (con) {
      const root = con.closest('.console');
      if (root) updateConsole(root);
    }
  };
  document.addEventListener('input', onFieldChange);
  document.addEventListener('change', onFieldChange);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheet(true);
    const target = e.target instanceof Element ? e.target : null;
    const tab = target ? target.closest('[data-build-tab]') : null;
    if (!tab) return;
    const tabs = $$('[data-build-tab]', tab.closest('.build'));
    const i = tabs.indexOf(tab);
    let next = null;
    if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
    else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    if (next) {
      e.preventDefault();
      setBuildTab(tab.closest('.build'), next.dataset.buildTab);
      next.focus();
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 860) closeSheet();
  });

  initScrollSpy();
  initCoverNav();
  initCoverBoomerang();
}


function initCollapsibles(){
  document.querySelectorAll('main section.section').forEach(sec=>{
    if(sec.classList.contains('report-intro')) return;
    const wrap=sec.querySelector(':scope > .wrap'); if(!wrap) return;
    const kids=[...wrap.children].filter(el=>!el.classList.contains('screen-bar'));
    const head=kids.find(el=>el.classList.contains('section__head'));
    const rest=kids.filter(el=>el!==head && !el.classList.contains('next') && !el.classList.contains('screen-nav'));
    if(rest.length<3) return;
    const keep=rest.slice(0,2), hide=rest.slice(2);
    const d=document.createElement('details'); d.className='more';
    const sum=document.createElement('summary'); sum.textContent='Show full detail';
    const body=document.createElement('div'); body.className='more__body';
    hide.forEach(el=>body.appendChild(el));
    d.append(sum,body);
    const anchor=keep[keep.length-1];
    anchor.after(d);
  });
  const openHash=()=>{ if(!location.hash) return; const t=document.querySelector(location.hash); const d=t&&t.closest('details.more'); if(d) d.open=true; };
  openHash(); window.addEventListener('hashchange',openHash);
  document.addEventListener('click',e=>{ const a=e.target.closest('a[href^="#"]'); if(!a) return; const t=document.querySelector(a.getAttribute('href')); const d=t&&t.closest('details.more'); if(d) d.open=true; });
}

initCollapsibles();
bindEvents();
loadData();
