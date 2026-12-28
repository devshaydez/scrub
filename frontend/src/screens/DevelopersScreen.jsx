import { useMemo, useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { AddrLine, CmdLine, CopyButton, ErrorState, ExtLink, Loading, PlainCode, Tech } from '../components/ui.jsx';
import { useData, useUi } from '../lib/context.jsx';
import { VERIFY_COMMAND, buildAuditPacket, headline, packetCsv, readBack, routeRequestJson } from '../lib/derive.js';
import { UNAVAILABLE, fmtUsdc, hasValue, orUnavailable, shortHash } from '../lib/format.js';

function downloadTextFile(name, text, type, showToast) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Downloaded ${name}`);
}

function ContractsTab({ data }) {
  const c = data.contracts || {};
  const y = data.yield || {};
  const h = headline(data);

  const rows = [
    ['Router', 'Stellar testnet', 'Runs the five gates, then burns USDC through Circle CCTP.', c.router, 'stellar', ''],
    ['Quorum', 'Stellar testnet', 'Reads USDC peg and BTC/USD NAV oracles.', c.quorum, 'stellar', ''],
    ['Attestor registry', 'Stellar testnet', 'Tracks active ML-DSA-65 attestor keys.', c.attestorRegistry, 'stellar', ''],
    ['Axelar adapter', 'Stellar testnet', 'Audit-trail messaging only (no tokens moved).', c.axelarAdapter, 'stellar', ''],
    ['LayerZero adapter', 'Stellar testnet', 'Audit-trail messaging only (no tokens moved).', c.layerzeroAdapter, 'stellar', ''],
    ['ScrubVaultV2', 'Base Sepolia', 'Holds minted USDC, credits positions, supplies to Aave v3.', y.vaultV2 || data.evmVaultV2 || h.vault, 'base', 'Headline vault'],
    ['Axelar receiver', 'Base Sepolia', 'Receives Axelar route-ID audit messages.', c.axelarReceiverBaseSepolia, 'base', ''],
    ['LayerZero receiver', 'Arbitrum Sepolia', 'Receives LayerZero route-ID audit messages.', c.layerzeroReceiverArbSepolia, 'arbitrum', ''],
    ['Test peg reader', 'Stellar testnet', 'Used strictly for the 0.95 depeg attack-lab test.', c.testPegReader, 'stellar', 'Test only'],
  ].filter((r) => hasValue(r[3]));

  const o = data.oracles || {};
  const ax = data.axelar || {};
  const lz = data.layerzero || {};
  const tp = data.testPegReader || {};
  const moreRows = [
    ['Aave v3 pool (Base Sepolia)', y.pool, 'base'],
    ['Aave aToken (aBasSepUSDC)', y.aToken, 'base'],
    ['Circle CCTP USDC (Base Sepolia)', y.asset, 'base'],
    ['Groth16 position verifier', y.positionVerifier, 'base'],
    ['Matrix vault (destructive tests)', data.matrixVault?.address, 'base'],
    ['Reflector reader (Stellar)', o.reflector, 'stellar'],
    ['RedStone reader (Stellar)', o.redstone, 'stellar'],
    ['Chainlink BTC/USD proxy (Stellar)', o.chainlinkProxy, 'stellar'],
    ['Test quorum (depeg test only)', tp.testQuorum, 'stellar'],
    ['Test router (depeg test only)', tp.testRouter, 'stellar'],
    ['Axelar gateway (Stellar)', ax.gateway, 'stellar'],
    ['LayerZero endpoint (Stellar)', lz.endpoint, 'stellar'],
  ].filter((r) => hasValue(r[1]));

  return (
    <div>
      <div className="table-wrap">
        <table className="data-table" aria-label="Deployed contracts">
          <thead>
            <tr>
              <th scope="col">Contract</th>
              <th scope="col">Chain</th>
              <th scope="col">Role</th>
              <th scope="col">Address</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, chain, role, addr, key, flag]) => (
              <tr key={name}>
                <td data-label="Contract">
                  <span className="rowtitle">{name}{flag ? <span className="muted" style={{ fontWeight: 400 }}> · {flag}</span> : null}</span>
                </td>
                <td data-label="Chain">
                  <span className="chain-label">{chain}</span>
                </td>
                <td data-label="Role">{role}</td>
                <td data-label="Address"><AddrLine addr={addr} chain={key} label={`${name} address`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Tech summary="Supporting addresses: oracles, Aave v3, test deployments" className="tech--block">
        <ul className="addr-list">
          {moreRows.map(([name, addr, chain]) => (
            <li key={name}>
              <span className="addr-list__name">{name}</span>
              <AddrLine addr={addr} chain={chain} label={`${name} address`} />
            </li>
          ))}
        </ul>
      </Tech>

      <div className="source-row">
        <ExtLink href="https://github.com/devshaydez/scrub">GitHub repo</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/ARCHITECTURE.md">ARCHITECTURE.md</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/STATUS.md">STATUS.md</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/docs/DETAILS.md">docs/DETAILS.md</ExtLink>
        <ExtLink href="../deployments.json">deployments.json</ExtLink>
      </div>
    </div>
  );
}

// The demo backend lives on the Vercel mirror; GitHub Pages has no /api,
// so call it cross-origin (the function sends CORS headers). Localhost
// dev keeps the relative path.
const DEMO_API = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  ? '/api/demo'
  : 'https://scrub-live.vercel.app/api/demo';

const BREAK_CASES = [
  ['break-replay', 'Replay old epoch'],
  ['break-depeg', 'Force USDC depeg (0.95 test reader)'],
  ['break-undercollat', 'Under-collateralize reserves (ratio 99.99%)'],
];

// Free public Stellar mainnet RPCs, tried in order. The browser panel
// only calls getHealth / getLatestLedger (plain JSON-RPC, no XDR, no
// signing, no spend) for a live ledger check. The Reflector prices
// shown are a recorded simulation read, labeled as such, because a
// live lastprice simulation needs XDR envelope construction and the
// frontend carries no Stellar SDK.
const MAINNET_RPCS = [
  'https://mainnet.sorobanrpc.com',
  'https://soroban-rpc.mainnet.stellar.gateway.fm',
];
const MAINNET_RECORDED = {
  date: '2026-12-26',
  btcUsd: '$48,909.26',
  usdcUsd: '$0.99982',
  ledger: '66,194,955',
  reflector: 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN',
};

async function mainnetRpc(rpc, method) {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(rpc, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(body.error.message || 'RPC error');
    return body.result;
  } finally {
    window.clearTimeout(timer);
  }
}

export function DemoPanel({ data }) {
  const h = headline(data);
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [breaking, setBreaking] = useState(false);
  const [breakResults, setBreakResults] = useState([]);
  const [mainnetBusy, setMainnetBusy] = useState(false);
  const [mainnetLive, setMainnetLive] = useState(null);
  async function call(action, extra = {}) {
    setBusy(true);
    try {
      const res = await fetch(DEMO_API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      return body;
    } finally { setBusy(false); }
  }
  async function refused() {
    try { const r = await call('refused');
      setOut(r.refused ? `REFUSED live: over-cap route blocked by demo router ${r.router}` : 'Not refused');
    } catch (e) { setOut(`Demo backend unavailable here (${e.message}). Recorded fallback: 21 blocked attacks in the attack lab.`); }
  }
  async function route() {
    try {
      const r = await call('route');
      setOut(`Burned 0.2 USDC live. Burn tx ${r.burnTx} route ${r.routeId}. Waiting for mint, credit, supply...`);
      for (let i = 0; i < 30; i++) {
        await new Promise((x) => setTimeout(x, 10000));
        const st = await call('status', { burnTx: r.burnTx, routeId: r.routeId });
        setOut(`Burn ${r.burnTx} · iris ${st.iris}` +
          (st.mintTx ? ` · mint ${st.mintTx}` : '') +
          (st.creditTx ? ` · credit ${st.creditTx}` : '') + (st.supplyTx ? ` · supply ${st.supplyTx}` : ''));
        if (st.supplyTx || st.complete) break;
      }
    } catch (e) {
      setOut(`Demo backend unavailable here (${e.message}). Recorded fallback, headline route: burn ${h.burnTx || ''} mint ${h.mintTx || ''} credit ${h.creditTx || ''} supply ${h.supplyTx || ''}`);
    }
  }
  // One button, three real attacks run sequentially against the demo
  // sandbox; each submits a failing testnet tx and lands here with its
  // blocked error and explorer link as soon as it is recorded.
  async function breakIt() {
    setBreaking(true);
    setBreakResults([]);
    for (const [action, name] of BREAK_CASES) {
      setBreakResults((prev) => [...prev, { action, name, state: 'running' }]);
      let row;
      try {
        const r = await call(action);
        row = r.blocked
          ? { action, name, state: 'blocked', error: r.error, explorerUrl: r.explorerUrl, txHash: r.txHash }
          : { action, name, state: 'not-blocked', error: 'NOT BLOCKED (simulation succeeded, nothing submitted)' };
      } catch (e) {
        row = { action, name, state: 'error', error: `Demo backend unavailable (${e.message})` };
      }
      setBreakResults((prev) => prev.map((x) => (x.action === action ? row : x)));
    }
    setBreaking(false);
  }
  // Live mainnet health + latest ledger only. This never signs or
  // submits anything and does not fetch a live price; the prices in
  // the panel stay the labeled recorded read.
  async function readMainnet() {
    setMainnetBusy(true);
    let lastError;
    for (const rpc of MAINNET_RPCS) {
      try {
        const [health, latest] = await Promise.all([
          mainnetRpc(rpc, 'getHealth'),
          mainnetRpc(rpc, 'getLatestLedger'),
        ]);
        const ledger = latest?.sequence ?? health?.latestLedger;
        if (!hasValue(ledger)) throw new Error('no ledger in RPC response');
        setMainnetLive({
          ledger: Number(ledger).toLocaleString('en-US'),
          status: health?.status || 'unknown',
          rpc,
        });
        setMainnetBusy(false);
        return;
      } catch (e) {
        lastError = e;
      }
    }
    setMainnetLive({ error: lastError?.message || 'unreachable' });
    setMainnetBusy(false);
  }
  return (
    <article className="recipe-card">
      <div className="recipe-card__head"><h3>Try it live (testnet demo sandbox)</h3></div>
      <p>Separate prefunded demo router and vault, rate-limited. Refused simulates an over-cap route; Route burns 0.2 testnet USDC through every gate, then mint, credit and Aave supply update here. Try to move unbacked USDC runs three real attacks in sequence, each submitted as a failing testnet transaction so the block is recorded on-chain: replaying the accepted attestation epoch, routing against a demo test router whose quorum reads a labeled 0.95 test peg reader (not a live oracle), and signing a report with reserves at 99.99% of liabilities. On hosts without the demo backend, recorded headline evidence is shown and labeled.</p>
      <ol className="addr-list" aria-label="Treasurer and attestor flow">
        <li><span className="addr-list__name">1. Attestors report</span><span>2-of-3 attestors sign the reserves report; the ZK proof binds it on-chain.</span></li>
        <li><span className="addr-list__name">2. Treasurer requests</span><span>Amount, destination vault, nonce and expiry are fixed in the signed route request.</span></li>
        <li><span className="addr-list__name">3. Gate checklist</span><span>Reserves proof, peg, quorum, reserve balance, signatures and policy all check inside the route transaction.</span></li>
        <li><span className="addr-list__name">4. Pre-sign receipt, then execute</span><span>Any failed gate refuses the burn with a named error; a pass burns, mints, credits and supplies under one route ID.</span></li>
      </ol>
      <div className="ops-actions">
        <button type="button" className="btn btn--secondary" onClick={refused} disabled={busy || breaking}>Watch a bad transfer get refused</button>
        <button type="button" className="btn btn--secondary" onClick={route} disabled={busy || breaking}>Route 0.2 USDC live</button>
        <button type="button" className="btn btn--primary" onClick={breakIt} disabled={busy || breaking}>{breaking ? 'Trying...' : 'Try to move unbacked USDC'}</button>
      </div>
      {breakResults.length ? (
        <ul className="addr-list" aria-live="polite">
          {breakResults.map((r) => (
            <li key={r.action}>
              <span className="addr-list__name">{r.name}</span>
              <span>
                {r.state === 'running' ? 'submitting attack tx...' : r.state === 'blocked' ? `BLOCKED · ${r.error}` : r.error}{' '}
                {r.explorerUrl ? <ExtLink href={r.explorerUrl}>failed tx {shortHash(r.txHash)}</ExtLink> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {out ? <pre className="ops-out" aria-live="polite">{out}</pre> : null}
      <div className="recipe-card__head">
        <h3>Mainnet oracle read (recorded simulation, no spend)</h3>
      </div>
      <p>The same Reflector oracle interface the quorum reads on testnet answers on Stellar mainnet. Prices below are a recorded simulation read from {MAINNET_RECORDED.date}, not a live price. Read mainnet oracle checks live mainnet health and the latest ledger from your browser; nothing is signed, submitted, or spent.</p>
      <ul className="addr-list" aria-live="polite">
        <li>
          <span className="addr-list__name">BTC/USD (recorded {MAINNET_RECORDED.date})</span>
          <span>{MAINNET_RECORDED.btcUsd}</span>
        </li>
        <li>
          <span className="addr-list__name">USDC/USD (recorded {MAINNET_RECORDED.date})</span>
          <span>{MAINNET_RECORDED.usdcUsd}</span>
        </li>
        <li>
          <span className="addr-list__name">Recorded at mainnet ledger</span>
          <span>{MAINNET_RECORDED.ledger}</span>
        </li>
        <li>
          <span className="addr-list__name">Reflector mainnet oracle</span>
          <PlainCode value={MAINNET_RECORDED.reflector} />
        </li>
        <li>
          <span className="addr-list__name">Live mainnet ledger</span>
          <span>
            {mainnetBusy
              ? 'reading mainnet...'
              : mainnetLive?.ledger
                ? `${mainnetLive.ledger} · health ${mainnetLive.status} · via ${mainnetLive.rpc}`
                : mainnetLive?.error
                  ? `live check unavailable (${mainnetLive.error}); recorded read above still stands`
                  : 'not read yet'}
          </span>
        </li>
      </ul>
      <div className="ops-actions">
        <button type="button" className="btn btn--secondary btn--sm" onClick={readMainnet} disabled={mainnetBusy}>{mainnetBusy ? 'Reading...' : 'Read mainnet oracle'}</button>
      </div>
      <CmdLine text="node scripts/mainnet-readonly.mjs" label="reproduce the recorded mainnet read" />
      <p>Reproduce the recorded prices yourself: simulation only, no keys, no XLM spent.</p>
      <CmdLine text="cd scripts && npm ci && cd ../circuits && npm ci && cd .. && node scripts/live-route.mjs" label="one-command fresh route" />
      <p>Or run your own fresh instance end to end: throwaway keys, sandbox router, proof, refused over-cap, real burn. No keys or funds needed.</p>
    </article>
  );
}

function CliTab({ data }) {
  const c = data.contracts || {};
  const y = data.yield || {};
  const h = headline(data);
  const vault = h.vault || data.evmVaultV2 || y.vaultV2;

  return (
    <div className="recipe-grid">
      <DemoPanel data={data} />
      <article className="recipe-card">
        <div className="recipe-card__head">
          <h3>Judge verification (no keys)</h3>
        </div>
        <CmdLine text={VERIFY_COMMAND} label="fresh clone verify command" />
        <p>Re-checks RPC health, router instance, attestation and burn transactions, Base Sepolia vault code, and recorded artifact hashes.</p>
      </article>

      <article className="recipe-card">
        <div className="recipe-card__head">
          <h3>Operator demo &amp; fresh route scripts</h3>
        </div>
        <CmdLine text="node scripts/fresh-headline-route.mjs --preflight" label="preflight command" />
        <CmdLine text="node scripts/fresh-headline-route.mjs" label="fresh route command" />
        <CmdLine text="node scripts/demo.mjs route-cctp" label="demo route command" />
        <p>Preflight reads balances, pause state, nonces, and live oracle readings without submitting. The full run attests, burns, mints, credits, and supplies.</p>
      </article>

      <article className="recipe-card">
        <div className="recipe-card__head">
          <h3>Local CLI utilities</h3>
        </div>
        <CmdLine text="node cli/bin/scrub.js verify" label="CLI verify command" />
        <CmdLine text="node cli/bin/scrub.js attack" label="CLI attack command" />
        <CmdLine text="node cli/bin/scrub.js break-it" label="CLI break-it command" />
        <CmdLine text="node cli/bin/scrub.js keygen --role treasurer" label="treasurer keygen command" />
        <p>Break-it needs no keys: it creates a throwaway friendbot account and simulates one-signature, over-cap and stale/bad-signature requests against the deployed router. Simulations only; nothing is submitted and no funds move. Keygen writes mode-0600 gitignored test keys to <code>cli/keys/</code>.</p>
      </article>

      <div className="contracts-grid">
        <article className="contract-card">
          <div className="contract-card__head">
            <h3>Router entry points</h3>
          </div>
          <AddrLine addr={c.router} chain="stellar" short label="router address" />
          <Tech summary="9 key functions">
            <ul className="entry-list">
              <li><code>submit_attestation(signers, report, proof, signals)</code><span>Verifies 2-of-3 ML-DSA-65 + Groth16 proof.</span></li>
              <li><code>route(attestation_id, req, treasurer_sig)</code><span>Runs peg, quorum, sig, and policy gates before CCTP burn.</span></li>
              <li><code>pause() / unpause() / paused()</code><span>Emergency circuit breaker.</span></li>
              <li><code>propose_allow_destination(domain)</code><span>New destination: 48h timelock, guardian veto. Removal is instant.</span></li>
              <li><code>propose_allow_vault(vault)</code><span>New vault: 48h timelock, guardian veto. Removal is instant.</span></li>
              <li><code>set_max_route_amount(amount)</code><span>Cap tightening instant; raising above deploy baseline is timelocked.</span></li>
              <li><code>propose_treasurer_rotation(pk) / veto_admin_change(id)</code><span>Loosening changes wait 48h; separate guardian key can veto.</span></li>
              <li><code>propose_recovery(recipient, amount)</code><span>Admin proposes; 48-hour public timelock starts.</span></li>
              <li><code>execute_recovery(id, treasurer_sig)</code><span>After the delay, admin plus treasurer ML-DSA-65 signature executes. No instant or single-key drain.</span></li>
              <li><code>cancel_recovery(id)</code><span>Admin cancels before execution.</span></li>
            </ul>
          </Tech>
        </article>

        <article className="contract-card">
          <div className="contract-card__head">
            <h3>ScrubVaultV2 entry points</h3>
          </div>
          <AddrLine addr={vault} chain="base" short label="vault address" />
          <Tech summary="5 key functions">
            <ul className="entry-list">
              <li><code>creditRoute(routeId, amount, commitment)</code><span>Credits CCTP mint into a commitment position.</span></li>
              <li><code>supplyToAave(amount)</code><span>Supplies idle USDC to Aave v3.</span></li>
              <li><code>withdrawWithProof(...)</code><span>Ownership Groth16 proof + single-use nullifier.</span></li>
              <li><code>totalAssets() / sharePrice()</code><span>Read-only vault accounting.</span></li>
              <li><code>withdrawFromAave(amount)</code><span>Pulls liquidity back from Aave.</span></li>
            </ul>
          </Tech>
        </article>
      </div>
    </div>
  );
}

function RequestTab({ data }) {
  const h = headline(data);
  const y = data.yield || {};
  const vault = h.vault || data.evmVaultV2 || y.vaultV2 || '';
  const [form, setForm] = useState({
    amount: String(h.amountBurnedUsdc ?? 1),
    dest: '6',
    vault,
    nonce: String(h.nonce ?? 1),
    expiry: '30',
    rail: '0',
  });

  const preview = useMemo(() => routeRequestJson(form), [form]);
  const previewJson = useMemo(() => JSON.stringify(preview, null, 2), [preview]);
  const issues = useMemo(() => {
    const out = [];
    if (!(Number(form.amount) > 0)) out.push('Amount must be greater than zero (PolicyLimit #8).');
    else if (preview.amount % 10 !== 0) out.push('Sub-1e-6 remainder cannot be carried by CCTP (InvalidAmount #12).');
    if (form.vault === '0x000000000000000000000000000000000000dEaD') out.push('Unlisted vault address (VaultNotAllowed #14).');
    if (Number(form.rail) !== 0) out.push('Only rail 0 (Circle CCTP) settles USDC (RailNotAllowed #22).');
    return out;
  }, [form, preview]);

  const setField = (name) => (e) => setForm((prev) => ({ ...prev, [name]: e.target.value }));

  return (
    <div className="req-layout">
      <div className="form-panel">
        <h3>RouteRequest parameters</h3>
        <label className="field"><span>Amount (USDC)</span><input type="number" inputMode="decimal" min="0" step="0.0000001" value={form.amount} onChange={setField('amount')} /></label>
        <label className="field">
          <span>Destination domain</span>
          <select value={form.dest} onChange={setField('dest')}>
            <option value="6">Base Sepolia · domain 6</option>
            <option value="27">Stellar · domain 27</option>
          </select>
        </label>
        <label className="field">
          <span>Vault</span>
          <select value={form.vault} onChange={setField('vault')}>
            <option value={vault}>Recorded vault · allowlisted</option>
            <option value="0x000000000000000000000000000000000000dEaD">Example unlisted · 0x...dEaD</option>
          </select>
        </label>
        <label className="field"><span>Nonce</span><input type="number" min="0" step="1" value={form.nonce} onChange={setField('nonce')} /></label>
        <label className="field"><span>Expires in (minutes)</span><input type="number" min="1" step="1" value={form.expiry} onChange={setField('expiry')} /></label>
        <label className="field">
          <span>Rail</span>
          <select value={form.rail} onChange={setField('rail')}>
            <option value="0">0 · Circle CCTP (production rail)</option>
            <option value="1">1 · Disallowed (RailNotAllowed #22)</option>
          </select>
        </label>
      </div>

      <div className="code-panel">
        <div className="code-panel__head">
          <h3>Request shape</h3>
          <CopyButton value={previewJson} label="route request JSON" />
        </div>
        <pre><code>{previewJson}</code></pre>
        {issues.length ? (
          <div className="warn-box">
            {issues.map((msg) => <p key={msg}>{msg}</p>)}
          </div>
        ) : (
          <p className="muted" style={{ fontSize: '0.84rem' }}>
            Shape check passed. Amounts are 7-decimal stroops (1 USDC = 10,000,000).
          </p>
        )}
      </div>
    </div>
  );
}

function OpsTab({ data, evidence }) {
  const { showToast } = useUi();
  const h = headline(data);
  const rb = readBack(data);
  const y = data.yield || {};

  const [role, setRole] = useState('treasurer');
  const [org, setOrg] = useState('');
  const [amount, setAmount] = useState('1');
  const [vault, setVault] = useState(hasValue(h.vault) ? String(h.vault) : '');
  const [nonce, setNonce] = useState(String((Number(h.nonce) || 0) + 1));
  const [expiry, setExpiry] = useState(String(Math.floor(Date.now() / 1000) + 3600));
  const [receiptOut, setReceiptOut] = useState('Keys never enter the browser: signing happens in ops/signer-service.mjs on your machine.');
  const [signing, setSigning] = useState(false);

  const [cap, setCap] = useState('');
  const [threshold, setThreshold] = useState('2');
  const [gOut, setGOut] = useState('Simulate proposed cap and threshold changes before any admin transaction.');
  const [wOut, setWOut] = useState('Click Check recorded withdrawal evidence to read proof, wrong-proof, and nullifier-reuse rows.');

  const signerReceipt = () => ({
    role,
    org: org || 'unlabeled',
    amount,
    destination: 'base-sepolia',
    vault,
    nonce: Number(nonce),
    expiry: Number(expiry),
    attestationId: h.attestationId || '',
    preflight: 'node ops/preflight.mjs',
  });

  const handleSign = async () => {
    const receipt = signerReceipt();
    if (receipt.role === 'auditor') {
      setReceiptOut('Auditor role is read-only.');
      return;
    }
    setSigning(true);
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch('http://127.0.0.1:8787/sign-route', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-scrub-role': receipt.role },
        body: JSON.stringify(receipt),
        signal: ctrl.signal,
      });
      const body = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
      setReceiptOut(JSON.stringify(body, null, 2));
    } catch (_) {
      setReceiptOut('Signer service unavailable: run SCRUB_TREASURER_KEY=<keyfile> node ops/signer-service.mjs locally. No key entered the browser.');
    } finally {
      window.clearTimeout(timer);
      setSigning(false);
    }
  };

  const handleGuardrails = () => {
    const thresholdNum = Number(threshold);
    const problems = [];
    if (cap !== '' && !(Number(cap) > 0)) problems.push('cap must be positive');
    if (!Number.isFinite(thresholdNum) || thresholdNum < 2) problems.push('threshold below 2 removes threshold protection');
    setGOut(
      JSON.stringify(
        {
          proposed: { capUsdc: cap !== '' ? Number(cap) : null, threshold: thresholdNum },
          problems,
          requires: 'two-person approval, admin tx, then verify read-back',
        },
        null,
        2
      )
    );
  };

  const handleWithdrawal = () => {
    const names = ['vault withdraw with proof', 'vault withdraw wrong proof', 'vault nullifier reuse'];
    const rows = evidence
      .filter((r) => r && names.includes(r.name))
      .map((r) => ({ name: r.name, result: orUnavailable(r.result), tx: orUnavailable(r.hash) }));
    setWOut(JSON.stringify({ vault: orUnavailable(h.vault), verifier: orUnavailable(y.positionVerifier), recorded: rows }, null, 2));
  };

  const handleDownload = (kind) => {
    const packet = buildAuditPacket(data);
    if (kind === 'csv') {
      downloadTextFile('scrub-audit-packet.csv', packetCsv(packet), 'text/csv', showToast);
    } else {
      downloadTextFile('scrub-audit-packet.json', JSON.stringify(packet, null, 2), 'application/json', showToast);
    }
  };

  return (
    <div>
      <div className="metric-grid">
        <div className="metric-card">
          <span className="metric-card__label">Headline route</span>
          <strong className="metric-card__value" style={{ fontSize: '1.35rem' }}>{hasValue(h.supplyTx) ? 'Supplied' : UNAVAILABLE}</strong>
          <span className="metric-card__sub">Route {shortHash(h.routeId)}</span>
        </div>
        <div className="metric-card">
          <span className="metric-card__label">Circle Iris</span>
          <strong className="metric-card__value" style={{ fontSize: '1.35rem' }}>{orUnavailable(h.irisStatus)}</strong>
          <span className="metric-card__sub">Recorded CCTP status</span>
        </div>
        <div className="metric-card">
          <span className="metric-card__label">Vault assets</span>
          <strong className="metric-card__value" style={{ fontSize: '1.35rem' }}>{fmtUsdc(rb.totalAssets)}</strong>
          <span className="metric-card__sub">Block {orUnavailable(rb.block)}</span>
        </div>
        <div className="metric-card">
          <span className="metric-card__label">Live alerts CLI</span>
          <strong className="metric-card__value" style={{ fontSize: '1.05rem', fontFamily: 'var(--font-mono)' }}>ops/alerts.mjs</strong>
          <span className="metric-card__sub">Run locally for checks</span>
        </div>
      </div>

      <article className="ops-panel">
        <div className="ops-panel__head">
          <div>
            <h3>Local signer console</h3>
            <p className="ops-panel__lead">Build a pre-sign receipt and optionally send it to <code>127.0.0.1:8787/sign-route</code>. Keys never enter the browser.</p>
          </div>
        </div>
        <div className="ops-form-grid">
          <label className="field">
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="treasurer">Treasurer · signs routes</option>
              <option value="attestor">Attestor · signs reports</option>
              <option value="auditor">Auditor · read-only</option>
            </select>
          </label>
          <label className="field"><span>Org label</span><input type="text" placeholder="fund name (label only)" value={org} onChange={(e) => setOrg(e.target.value)} /></label>
          <label className="field"><span>Amount USDC</span><input type="number" min="0" step="0.000001" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="field"><span>Vault</span><input type="text" spellCheck="false" value={vault} onChange={(e) => setVault(e.target.value)} /></label>
          <label className="field"><span>Nonce</span><input type="number" min="0" value={nonce} onChange={(e) => setNonce(e.target.value)} /></label>
          <label className="field"><span>Expiry (unix)</span><input type="number" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
        </div>
        <div className="ops-actions">
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setReceiptOut(JSON.stringify(signerReceipt(), null, 2))}>
            Show pre-sign receipt
          </button>
          <button type="button" className="btn btn--primary btn--sm" onClick={handleSign} disabled={signing}>
            {signing ? 'Calling local signer...' : 'Sign via 127.0.0.1:8787'}
          </button>
        </div>
        <pre className="ops-out" aria-live="polite">{receiptOut}</pre>
      </article>

      <div className="ops-grid">
        <article className="ops-panel">
          <div className="ops-panel__head">
            <h3>Guardrails diff</h3>
          </div>
          <div className="ops-form-grid ops-form-grid--two">
            <label className="field"><span>Cap (USDC)</span><input type="number" min="0" placeholder="e.g. 25" value={cap} onChange={(e) => setCap(e.target.value)} /></label>
            <label className="field"><span>Threshold</span><input type="number" min="1" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={handleGuardrails}>Simulate diff</button>
          <pre className="ops-out" aria-live="polite">{gOut}</pre>
        </article>

        <article className="ops-panel">
          <div className="ops-panel__head">
            <h3>Withdrawal check</h3>
          </div>
          <p className="ops-panel__lead">Verify recorded Groth16 withdrawal, wrong-proof rejection, and nullifier-reuse block.</p>
          <button type="button" className="btn btn--secondary btn--sm" onClick={handleWithdrawal}>Check withdrawal evidence</button>
          <pre className="ops-out" aria-live="polite">{wOut}</pre>
        </article>

        <article className="ops-panel">
          <div className="ops-panel__head">
            <h3>Audit packet export</h3>
          </div>
          <p className="ops-panel__lead">Generated locally in the browser from <code>deployments.json</code> with route hashes and verifier command.</p>
          <div className="ops-actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => handleDownload('json')}>Download JSON</button>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => handleDownload('csv')}>Download CSV</button>
          </div>
        </article>
      </div>
    </div>
  );
}

export function DevelopersScreen({ screen, route, navigate }) {
  const { loading, errorDetail, retry, data, evidence } = useData();
  const [requestActive, setRequestActive] = useState(false);
  const routeTab = ['contracts', 'cli', 'ops'].includes(route?.subTab) ? route.subTab : 'contracts';
  const currentTab = requestActive ? 'request' : routeTab;

  const handleTab = (next) => {
    if (next === 'request') {
      setRequestActive(true);
      return;
    }
    setRequestActive(false);
    if (next === 'contracts') navigate('/contracts');
    else if (next === 'cli') navigate('/build');
    else if (next === 'ops') navigate('/ops');
  };

  return (
    <ScreenFrame screen={screen}>
      <header className="screen-head">
        <h1 id="developers-title">Everything needed to inspect, integrate, or audit Scrub.</h1>
        <p className="screen-head__lead">
          Deployed contract addresses, copyable CLI and operator commands, unsigned route request builder, and local operations tools for the testnet deployment.
        </p>
      </header>

      <div className="tab-bar" role="tablist" aria-label="Developer tools">
        <button type="button" role="tab" aria-selected={currentTab === 'contracts'} className={`tab-btn${currentTab === 'contracts' ? ' is-active' : ''}`} onClick={() => handleTab('contracts')}>Contracts</button>
        <button type="button" role="tab" aria-selected={currentTab === 'cli'} className={`tab-btn${currentTab === 'cli' ? ' is-active' : ''}`} onClick={() => handleTab('cli')}>CLI &amp; Scripts</button>
        <button type="button" role="tab" aria-selected={currentTab === 'request'} className={`tab-btn${currentTab === 'request' ? ' is-active' : ''}`} onClick={() => handleTab('request')}>Route Request</button>
        <button type="button" role="tab" aria-selected={currentTab === 'ops'} className={`tab-btn${currentTab === 'ops' ? ' is-active' : ''}`} onClick={() => handleTab('ops')}>Operations &amp; Audit</button>
      </div>

      {loading ? (
        <Loading>Loading deployment records...</Loading>
      ) : errorDetail ? (
        <ErrorState detail={errorDetail} onRetry={retry} />
      ) : currentTab === 'contracts' ? (
        <ContractsTab data={data} />
      ) : currentTab === 'cli' ? (
        <CliTab data={data} />
      ) : currentTab === 'request' ? (
        <RequestTab data={data} />
      ) : (
        <OpsTab data={data} evidence={evidence} />
      )}
    </ScreenFrame>
  );
}
