import { useEffect, useMemo, useRef, useState } from 'react';
import { CmdLine, CopyButton, ErrorState, ExtIcon, StatusText } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { VERIFY_COMMAND, consoleGates, headline, routeRequestJson } from '../lib/derive.js';
import { explorerTx, first, fmtInt, fmtUsdc, fmtUsdcWhole, orUnavailable, shortHash } from '../lib/format.js';
import { liveCheckSpecs, runLiveSpecs } from '../lib/live.js';

const BASE_FORM = {
  amount: '1',
  vault: 'recorded',
  expiry: 'valid',
  rail: '0',
  overCap: false,
  nonceUsed: false,
  paused: false,
  proofMismatch: false,
  reservesBelow: false,
  pegBroken: false,
  stale: false,
  disagree: false,
  badSig: false,
  oneAttestor: false,
  duplicate: false,
};

const PRESETS = [
  { id: 'valid', label: 'Valid headline route', sub: '5 / 5 gates pass', pass: true, patch: {} },
  { id: 'depeg', label: 'USDC depeg $0.95', sub: 'PegBroken #19', pass: false, patch: { pegBroken: true } },
  { id: 'insolvent', label: 'Insolvent reserves', sub: 'Circuit refusal', pass: false, patch: { reservesBelow: true } },
  { id: 'badsig', label: 'Tampered sig', sub: 'CAP-87 host trap', pass: false, patch: { badSig: true } },
  { id: 'overcap', label: 'Over cap', sub: 'PolicyLimit #8', pass: false, patch: { amount: '50000', overCap: true } },
  { id: 'replay', label: 'Replayed nonce', sub: 'NonceUsed #6', pass: false, patch: { nonceUsed: true } },
  { id: 'paused', label: 'Emergency pause', sub: 'Paused #9', pass: false, patch: { paused: true } },
  { id: 'rail', label: 'Non-CCTP rail', sub: 'RailNotAllowed #22', pass: false, patch: { rail: '1' } },
];

const TOGGLE_GROUPS = [
  {
    title: 'Proof failures',
    items: [
      ['reservesBelow', 'Reserves below liabilities'],
      ['proofMismatch', 'Proof for a different report'],
    ],
  },
  {
    title: 'Price failures',
    items: [
      ['pegBroken', 'USDC out of $0.99 to $1.01 band'],
      ['stale', 'Stale oracle reading'],
      ['disagree', 'BTC/USD feeds disagree'],
    ],
  },
  {
    title: 'Signature failures',
    items: [
      ['badSig', 'Tampered treasurer signature'],
      ['oneAttestor', 'Only one attestor signed'],
      ['duplicate', 'Duplicate attestor signer'],
    ],
  },
  {
    title: 'Policy failures',
    items: [
      ['overCap', 'Amount exceeds spending cap'],
      ['nonceUsed', 'Route nonce already used'],
      ['paused', 'Emergency pause active'],
    ],
  },
];

const DEFAULT_RPC_LABELS = [
  'Stellar RPC health',
  'Stellar attestation transaction',
  'Stellar burn transaction',
  'Base vault contract',
  'Base mint transaction',
  'Base credit transaction',
  'Base supply transaction',
];

function GateSimulatorWorkspace({ data, attacks }) {
  const h = headline(data);
  const initialAmount = String(h.amountBurnedUsdc ?? 1);
  const [form, setForm] = useState(() => ({ ...BASE_FORM, amount: initialAmount }));
  const [activePreset, setActivePreset] = useState('valid');
  const [simStep, setSimStep] = useState(5);
  const [running, setRunning] = useState(false);
  const timersRef = useRef([]);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const gates = useMemo(() => consoleGates(form, data), [form, data]);
  const firstFailIdx = gates.findIndex((g) => g.items.length > 0);
  const blockedCount = gates.filter((g) => g.items.length > 0).length;
  const amountNum = Number(form.amount);
  const stroops = Number.isFinite(amountNum) ? Math.round(amountNum * 1e7) : 0;

  const requestPreview = useMemo(
    () =>
      routeRequestJson({
        amount: form.amount,
        dest: '6',
        vault: form.vault === 'recorded' ? h.vault || '' : '0x000000000000000000000000000000000000dEaD',
        nonce: h.nonce ?? 1,
        expiry: form.expiry === 'expired' ? 0 : 30,
        rail: form.rail,
      }),
    [form, h.vault, h.nonce]
  );

  const runSimulation = (targetGates = gates) => {
    clearTimers();
    setRunning(true);
    setSimStep(0);
    const failAt = targetGates.findIndex((g) => g.items.length > 0);
    const stopStep = failAt === -1 ? 5 : failAt;
    for (let i = 1; i <= stopStep; i += 1) {
      const t = window.setTimeout(() => {
        setSimStep(i);
        if (i === stopStep) {
          setRunning(false);
        }
      }, i * 240);
      timersRef.current.push(t);
    }
    if (stopStep === 0) {
      const t = window.setTimeout(() => {
        setSimStep(5);
        setRunning(false);
      }, 280);
      timersRef.current.push(t);
    }
  };

  const applyPreset = (preset) => {
    const nextForm = { ...BASE_FORM, amount: initialAmount, ...preset.patch };
    setActivePreset(preset.id);
    setForm(nextForm);
    const nextGates = consoleGates(nextForm, data);
    runSimulation(nextGates);
  };

  const setField = (name) => (e) => {
    setActivePreset('');
    setForm((prev) => ({ ...prev, [name]: e.target.value }));
    setSimStep(5);
  };

  const setToggle = (name) => (e) => {
    setActivePreset('');
    setForm((prev) => ({ ...prev, [name]: e.target.checked }));
    setSimStep(5);
  };

  const matchingAttack = (gate) => {
    if (!gate.attackMatch) return null;
    return attacks.find((a) => a.name === gate.attackMatch) || null;
  };

  const stageState = (idx) => {
    if (running) {
      if (idx < simStep) return 'pass';
      if (idx === simStep) return 'checking';
      return 'halted';
    }
    if (firstFailIdx === -1) return 'pass';
    if (idx < firstFailIdx) return 'pass';
    if (idx === firstFailIdx) return 'blocked';
    return 'halted';
  };

  const settlementState = running ? (simStep >= 4 ? 'checking' : 'halted') : firstFailIdx === -1 ? 'pass' : 'halted';
  const netMinted = Number.isFinite(amountNum) && amountNum > 0.06 ? (amountNum - 0.06).toFixed(2) : amountNum > 0 ? amountNum.toFixed(2) : '0';

  return (
    <div className="app-workspace">
      <aside className="app-sidebar" aria-label="Scenarios">
        <div className="app-sidebar__head">
          <h2>Scenarios</h2>
        </div>

        <div className="app-preset-list" role="group" aria-label="Scenario presets">
          {PRESETS.map((p) => {
            const active = activePreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className={`app-preset${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => applyPreset(p)}
              >
                <span className={`preset-dot preset-dot--${p.pass ? 'pass' : 'block'}`} aria-hidden="true" />
                <span className="app-preset__text">
                  <span className="app-preset__label">{p.label}</span>
                  <span className="app-preset__sub">{p.sub}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="app-sidebar__foot">
          <p className="app-sidebar__foot-title">Recorded route</p>
          <p className="app-sidebar__foot-meta">
            {fmtUsdcWhole(h.amountBurnedUsdc ?? '1')} → {fmtUsdc(first(h.mintedUsdc6dec) ?? '940000')}
          </p>
          <p className="app-sidebar__foot-meta">
            29s end to end · Nonce {orUnavailable(h.nonce)} · Epoch {orUnavailable(h.epoch)}
          </p>
          <a href="#/route" className="textlink" style={{ fontSize: '0.84rem', marginTop: 6 }}>
            Inspect live route →
          </a>
        </div>
      </aside>

      <div className="app-main">
        <div
          className={`app-actionbar${
            running
              ? ' app-actionbar--running'
              : blockedCount > 0
                ? ' app-actionbar--blocked'
                : ' app-actionbar--pass'
          }`}
          aria-live="polite"
        >
          <div>
            <h1 className="app-actionbar__title">
              {running
                ? 'Evaluating on-chain gates...'
                : blockedCount > 0
                  ? `Transfer blocked: halted at Gate ${firstFailIdx + 1} (${gates[firstFailIdx].name})`
                  : `Route cleared: ${netMinted} USDC to Aave v3`}
            </h1>
            <p className="app-actionbar__sub">
              {running
                ? 'Running sequential checks across Stellar router gates.'
                : blockedCount > 0
                  ? `0 USDC burned · ${blockedCount} gate(s) failing`
                  : '5 / 5 gates passed · deterministic dry run'}
            </p>
          </div>
          <div className="app-actionbar__btns">
            <button type="button" className="btn btn--primary" onClick={() => runSimulation()} disabled={running}>
              {running ? 'Evaluating...' : 'Simulate Route Execution'}
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => applyPreset(PRESETS[0])}>
              Reset
            </button>
          </div>
        </div>

        <div className="app-grid">
          <form className="app-controls" onSubmit={(e) => { e.preventDefault(); runSimulation(); }}>
            <div className="wb-section">
              <h3 className="wb-section__title">Transfer parameters</h3>
              <div className="wb-fields">
                <label className="wb-field wb-field--full">
                  <span>Amount (USDC)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.0000001"
                    value={form.amount}
                    onChange={setField('amount')}
                  />
                  <span className="wb-field__hint">{fmtInt(stroops)} stroops (7 decimals)</span>
                </label>
                <label className="wb-field">
                  <span>Vault</span>
                  <select value={form.vault} onChange={setField('vault')}>
                    <option value="recorded">Recorded · allowlisted</option>
                    <option value="unlisted">Unlisted 0x...dEaD</option>
                  </select>
                </label>
                <label className="wb-field">
                  <span>Rail</span>
                  <select value={form.rail} onChange={setField('rail')}>
                    <option value="0">Rail 0 · Circle CCTP</option>
                    <option value="1">Rail 1 · Disallowed</option>
                  </select>
                </label>
                <label className="wb-field wb-field--full">
                  <span>Authorization expiry</span>
                  <select value={form.expiry} onChange={setField('expiry')}>
                    <option value="valid">Valid (in the future)</option>
                    <option value="expired">Expired</option>
                  </select>
                </label>
              </div>
            </div>

            {TOGGLE_GROUPS.map((grp) => (
              <fieldset className="wb-section" key={grp.title}>
                <legend className="wb-section__title">{grp.title}</legend>
                <div className="toggle-grid">
                  {grp.items.map(([key, label]) => {
                    const on = Boolean(form[key]);
                    return (
                      <label key={key} className={`toggle-row${on ? ' is-on' : ''}`}>
                        <span>{label}</span>
                        <input type="checkbox" checked={on} onChange={setToggle(key)} />
                        <span className="switch-track" aria-hidden="true" />
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </form>

          <div className="app-output">
            <ol className="pipeline" aria-label="Gate execution pipeline">
              {gates.map((g, idx) => {
                const st = stageState(idx);
                const atk = g.items.length ? matchingAttack(g) : null;
                const txUrl = atk && atk.hash ? explorerTx(atk.hash, atk.name) : null;
                return (
                  <li key={g.key} className={`pipeline-stage pipeline-stage--${st}`}>
                    <div className="pipeline-stage__head">
                      <div className="pipeline-stage__id">
                        <span className="pipeline-stage__num">0{idx + 1}</span>
                        <span className="pipeline-stage__name">{g.fullName}</span>
                      </div>
                      <StatusText
                        kind={
                          st === 'pass'
                            ? 'pass'
                            : st === 'blocked'
                              ? 'blocked'
                              : st === 'checking'
                                ? 'warn'
                                : 'neutral'
                        }
                      >
                        {st === 'pass'
                          ? 'Pass'
                          : st === 'blocked'
                            ? 'Blocked'
                            : st === 'checking'
                              ? 'Checking'
                              : 'Skipped'}
                      </StatusText>
                    </div>
                    {g.items.length > 0 ? (
                      <ul className="pipeline-errors">
                        {g.items.map((it, i) => (
                          <li className="pipeline-error-item" key={`${it.code}-${i}`}>
                            <span>{it.plain}</span>
                            <code className="error-code">{it.code}</code>
                          </li>
                        ))}
                        {atk ? (
                          <li className="pipeline-error-item" style={{ marginTop: 4 }}>
                            <span className="pipeline-stage__sub">Recorded testnet proof: {atk.name}</span>
                            {txUrl ? (
                              <a className="textlink" style={{ fontSize: '0.78rem' }} href={txUrl} target="_blank" rel="noopener">
                                {shortHash(atk.hash)} <ExtIcon />
                              </a>
                            ) : (
                              <span className="pipeline-stage__sub">Refused before tx</span>
                            )}
                          </li>
                        ) : null}
                      </ul>
                    ) : (
                      <p className="pipeline-stage__sub">
                        {st === 'halted'
                          ? 'Not reached because an upstream gate halted the route.'
                          : 'No failure injected. Recorded headline route passed this gate.'}
                      </p>
                    )}
                  </li>
                );
              })}

              <li className={`pipeline-stage pipeline-stage--${settlementState}`}>
                <div className="pipeline-stage__head">
                  <div className="pipeline-stage__id">
                    <span className="pipeline-stage__num">05</span>
                    <span className="pipeline-stage__name">Settlement · Circle CCTP → Base Vault → Aave v3</span>
                  </div>
                  <StatusText kind={settlementState === 'pass' ? 'pass' : settlementState === 'checking' ? 'warn' : 'neutral'}>
                    {settlementState === 'pass' ? 'Simulated OK' : settlementState === 'checking' ? 'Pending' : 'Locked'}
                  </StatusText>
                </div>
                <p className="pipeline-stage__sub">
                  {settlementState === 'pass'
                    ? `Headline route pattern: burn ${form.amount || '1'} USDC on Stellar, Circle mints ${netMinted} USDC (minus 0.06 testnet fee) into ScrubVaultV2, and supplies to Aave v3.`
                    : 'Burn never executes. Zero funds leave the Stellar treasury when any gate fails.'}
                </p>
              </li>
            </ol>

            <details className="wb-details">
              <summary>Inspect generated RouteRequest JSON (dry run, unsigned)</summary>
              <pre><code>{JSON.stringify(requestPreview, null, 2)}</code></pre>
            </details>

            <p className="app-disclaimer">
              Deterministic dry run built from deployments.json. No wallet connection, nothing signed or sent.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function LiveVerifierWorkspace({ data, loading, errorDetail, retry }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    if (running) return;
    if (!data) {
      setResult({ error: errorDetail || 'deployments.json is not loaded, so there are no recorded hashes to verify.' });
      return;
    }
    setRunning(true);
    const specs = liveCheckSpecs(data);
    setResult({ pending: specs.map((c) => c.label) });
    const results = await runLiveSpecs(specs);
    const passed = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok && !r.unreachable).length;
    const unreachable = results.filter((r) => !r.ok && r.unreachable).length;
    const when = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setResult({ specs, results, passed, failed, unreachable, when });
    setRunning(false);
  };

  const sidebarItems = result?.results
    ? result.specs.map((s, i) => ({
        label: s.label,
        state: result.results[i].ok ? 'pass' : result.results[i].unreachable ? 'warn' : 'blocked',
        text: result.results[i].ok ? 'Passed' : result.results[i].unreachable ? 'Unreachable' : 'Failed',
      }))
    : result?.pending
      ? result.pending.map((label) => ({ label, state: 'neutral', text: 'Checking' }))
      : DEFAULT_RPC_LABELS.map((label) => ({ label, state: 'neutral', text: 'Pending' }));

  return (
    <div className="app-workspace">
      <aside className="app-sidebar" aria-label="Verification checks">
        <div className="app-sidebar__head">
          <h2>Checks</h2>
        </div>

        <ul className="app-check-list">
          {sidebarItems.map((it) => (
            <li className="app-check-row" key={it.label}>
              <span className="app-check-row__label">{it.label}</span>
              <StatusText kind={it.state}>{it.text}</StatusText>
            </li>
          ))}
        </ul>

        <div className="app-sidebar__foot">
          <p className="app-sidebar__foot-title">CLI fallback</p>
          <CmdLine text="node cli/bin/scrub.js verify" label="CLI verify command" />
        </div>
      </aside>

      <div className="app-main">
        <div className="app-actionbar">
          <div>
            <h1 className="app-actionbar__title">Public Testnet RPC Verifier</h1>
            <p className="app-actionbar__sub">
              Read-only browser checks against public Stellar testnet and Base Sepolia RPCs. Nothing is signed or sent.
            </p>
          </div>
          <div className="app-actionbar__btns">
            <button
              type="button"
              className="btn btn--primary"
              onClick={run}
              disabled={running || loading}
              aria-busy={running}
            >
              {running ? 'Checking public RPCs...' : result?.results ? 'Run checks again' : 'Run Live Public-RPC Checks'}
            </button>
          </div>
        </div>

        <div className="app-verify-body">
          {result?.error ? (
            <ErrorState detail={result.error} onRetry={retry} />
          ) : result?.pending ? (
            <ul className="rpc-list">
              {result.pending.map((label) => (
                <li className="rpc-row" key={label}>
                  <span className="rpc-row__label">{label}</span>
                  <StatusText kind="neutral">Checking</StatusText>
                  <span className="rpc-row__detail">Querying public RPC...</span>
                </li>
              ))}
            </ul>
          ) : result?.results ? (
            <>
              <div className="rpc-summary" aria-live="polite">
                <strong>
                  {result.passed} passed
                  {result.failed ? ` · ${result.failed} failed` : ''}
                  {result.unreachable ? ` · ${result.unreachable} unreachable` : ''}
                </strong>
                <span className="muted mono">Checked at {result.when}</span>
              </div>
              <ul className="rpc-list">
                {result.results.map((r, i) => (
                  <li className="rpc-row" key={result.specs[i].label}>
                    <span className="rpc-row__label">{result.specs[i].label}</span>
                    <StatusText kind={r.ok ? 'pass' : r.unreachable ? 'warn' : 'blocked'}>
                      {r.ok ? 'Passed' : r.unreachable ? 'Unreachable' : 'Failed'}
                    </StatusText>
                    <span className="rpc-row__detail">{r.detail}</span>
                  </li>
                ))}
              </ul>
              <p className="table-note">
                Public RPCs can rate-limit or time out. Run the fresh-clone CLI command below as the canonical fallback.
              </p>
            </>
          ) : (
            <p className="state state--empty">
              Not run yet. Click <strong>Run Live Public-RPC Checks</strong> to verify the recorded transactions live from your browser.
            </p>
          )}

          <div className="verify-hero-card">
            <h2 style={{ fontSize: 'clamp(1.6rem, 2.4vw, 2.1rem)' }}>
              Re-check every hash from a fresh terminal.
            </h2>
            <div className="cmd cmd--big">
              <code>{VERIFY_COMMAND}</code>
              <CopyButton value={VERIFY_COMMAND} label="verify command" />
            </div>
            <div className="verify-steps-row">
              <div className="verify-step">
                <strong>Node 20, 22 or 24 LTS</strong>
                <p>No Rust, Circom, Foundry, or private keys required.</p>
              </div>
              <div className="verify-step">
                <strong>Paste and run</strong>
                <p>Clones the repo, installs CLI deps, queries public RPCs.</p>
              </div>
              <div className="verify-step">
                <strong>Read PASS / FAIL lines</strong>
                <p>Ends with RESULT: all public-data checks passed.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DemoScreen({ route, navigate }) {
  const { loading, errorDetail, retry, data, attacks } = useData();
  const activeTab = route?.subTab === 'verify' ? 'verify' : 'simulator';

  return (
    <div className="app-frame" id="demo">
      <header className="app-topbar">
        <div className="app-topbar__left">
          <a href="#/" className="brand" aria-label="Scrub, back to marketing site">
            <span className="brand__name">Scrub</span>
          </a>
          <span className="app-topbar__sep" aria-hidden="true">/</span>
          <span className="app-topbar__title">Workbench</span>
        </div>

        <div className="app-mode-switch" role="tablist" aria-label="Workbench mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'simulator'}
            className={`tab-btn${activeTab === 'simulator' ? ' is-active' : ''}`}
            onClick={() => navigate('/demo')}
          >
            Gate Simulator
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'verify'}
            className={`tab-btn${activeTab === 'verify' ? ' is-active' : ''}`}
            onClick={() => navigate('/verify')}
          >
            Live RPC Verifier
          </button>
        </div>

        <a href="#/" className="app-exit">← Back to site</a>
      </header>

      {activeTab === 'simulator' ? (
        loading ? (
          <div className="app-loading"><p className="loading">Loading recorded testnet route...</p></div>
        ) : errorDetail ? (
          <div className="app-loading"><ErrorState detail={errorDetail} onRetry={retry} /></div>
        ) : (
          <GateSimulatorWorkspace data={data} attacks={attacks} />
        )
      ) : (
        <LiveVerifierWorkspace data={data} loading={loading} errorDetail={errorDetail} retry={retry} />
      )}
    </div>
  );
}
