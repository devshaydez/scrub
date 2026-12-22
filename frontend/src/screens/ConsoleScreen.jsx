import { useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { Badge, EmptyState, ErrorState, HashLine, Loading } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { consoleGates, headline } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable } from '../lib/format.js';

const CHECK_FIELDS = [
  ['nonceUsed', 'Nonce already used'],
  ['paused', 'Emergency stop on'],
  ['proofMismatch', 'Proof for a different report'],
  ['reservesBelow', 'Reserves below liabilities'],
  ['pegBroken', 'USDC out of band'],
  ['stale', 'Stale reading'],
  ['disagree', 'Feeds disagree'],
  ['badSig', 'Bad treasurer signature'],
  ['oneAttestor', 'Only one attestor'],
  ['duplicate', 'Duplicate attestor'],
];

function RecordedStatus({ value }) {
  const s = String(value ?? '').toLowerCase();
  if (s.startsWith('real')) return <Badge kind="pass">Passed on the recorded route</Badge>;
  if (!s) return <Badge kind="off">{UNAVAILABLE}</Badge>;
  if (s.startsWith('unverified')) return <Badge kind="warn">Unverified</Badge>;
  if (s.startsWith('unavailable')) return <Badge kind="off">Unavailable</Badge>;
  return <Badge kind="neutral">Recorded</Badge>;
}

function ConsoleView({ data, evidence }) {
  const h = headline(data);
  const initial = {
    amount: String(h.amountBurnedUsdc ?? 1),
    vault: 'recorded',
    expiry: 'valid',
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
  const [form, setForm] = useState(initial);
  const setVal = (name) => (e) => setForm((prev) => ({ ...prev, [name]: e.target.value }));
  const setCheck = (name) => (e) => setForm((prev) => ({ ...prev, [name]: e.target.checked }));

  const gates = consoleGates(form, data);
  const blocked = gates.filter((g) => g.items.length).length;

  const threshold = data.thresholdAttestors?.threshold;
  const attestorIds = Array.isArray(data.thresholdAttestors?.attestors) ? data.thresholdAttestors.attestors.length : null;
  const allowVaultTx = data.txs?.allow_vault;
  const allowDestTx = data.txs?.allow_destination;
  const pausedRow = evidence.find((r) => r && r.name === 'route while paused');
  const timeline = [
    ['Attest reserves', 'Stellar', h.attestTx, 'stellar'],
    ['Burn USDC', 'Stellar', h.burnTx, 'stellar'],
    ['Mint to vault', 'Base', h.mintTx, 'base'],
    ['Credit position', 'Base', h.creditTx, 'base'],
    ['Supply to Aave', 'Base', h.supplyTx, 'base'],
  ];

  return (
    <div className="console">
      <div className="console__head">
        <span className="tag-note">Testnet preview · deterministic dry run</span>
        <Badge kind="neutral">Nothing is signed or sent</Badge>
      </div>
      <div className="console__layout">
        <form className="console__form" onSubmit={(e) => e.preventDefault()}>
          <div className="console__group">
            <h3 className="console__title">New route</h3>
            <label className="field"><span>Amount (USDC)</span><input type="number" inputMode="decimal" step="0.0000001" value={form.amount} onChange={setVal('amount')} /><small>Cap: 100 USDC per route, set at deploy in scripts/deploy.mjs (max_route_amount 1,000,000,000 base units; 1 USDC = 10,000,000 base units).</small></label>
            <label className="field">
              <span>Vault</span>
              <select value={form.vault} onChange={setVal('vault')}>
                <option value="recorded">Recorded vault · allowlisted</option>
                <option value="unlisted">Example unlisted vault</option>
              </select>
            </label>
            <label className="field">
              <span>Expiry</span>
              <select value={form.expiry} onChange={setVal('expiry')}>
                <option value="valid">In the future</option>
                <option value="expired">Expired</option>
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={form.nonceUsed} onChange={setCheck('nonceUsed')} /> Nonce already used</label>
            <label className="check"><input type="checkbox" checked={form.paused} onChange={setCheck('paused')} /> Emergency stop on</label>
          </div>
          <fieldset className="console__group">
            <legend className="console__title">Inject a proof failure</legend>
            <label className="check"><input type="checkbox" checked={form.proofMismatch} onChange={setCheck('proofMismatch')} /> Proof for a different report</label>
            <label className="check"><input type="checkbox" checked={form.reservesBelow} onChange={setCheck('reservesBelow')} /> Reserves below liabilities</label>
          </fieldset>
          <fieldset className="console__group">
            <legend className="console__title">Inject a price failure</legend>
            <label className="check"><input type="checkbox" checked={form.pegBroken} onChange={setCheck('pegBroken')} /> USDC out of band</label>
            <label className="check"><input type="checkbox" checked={form.stale} onChange={setCheck('stale')} /> Stale reading</label>
            <label className="check"><input type="checkbox" checked={form.disagree} onChange={setCheck('disagree')} /> Feeds disagree</label>
          </fieldset>
          <fieldset className="console__group">
            <legend className="console__title">Inject a signature failure</legend>
            <label className="check"><input type="checkbox" checked={form.badSig} onChange={setCheck('badSig')} /> Bad treasurer signature</label>
            <label className="check"><input type="checkbox" checked={form.oneAttestor} onChange={setCheck('oneAttestor')} /> Only one attestor</label>
            <label className="check"><input type="checkbox" checked={form.duplicate} onChange={setCheck('duplicate')} /> Duplicate attestor</label>
          </fieldset>
          <button className="btn btn--secondary btn--sm" type="button" onClick={() => setForm(initial)}>Reset to the recorded route</button>
        </form>
        <div className="console__out">
          <p className={`console__summary${blocked ? ' is-blocked' : ''}`} aria-live="polite">
            {blocked ? `${blocked} of 4 gates would block this request.` : 'All four gates would pass this request shape.'}
          </p>
          <div className="console__gates">
            {gates.map((g) => (
              <article className={`console-gate console-gate--${g.items.length ? 'blocked' : 'pass'}`} key={g.name}>
                <div className="console-gate__top">
                  <h4>{g.name}</h4>
                  <Badge kind={g.items.length ? 'blocked' : 'pass'}>{g.items.length ? 'Blocked' : 'Pass'}</Badge>
                </div>
                <p className="console-gate__step">{g.step} · recorded: <RecordedStatus value={g.recorded} /></p>
                {g.items.length ? (
                  <ul className="console-gate__list">
                    {g.items.map((it, i) => (
                      <li key={`${it.code}-${i}`}><span>{it.plain}</span><span className="code-tag">{it.code}</span></li>
                    ))}
                  </ul>
                ) : (
                  <p className="console-gate__ok">No injected failure. The recorded route passed this gate.</p>
                )}
              </article>
            ))}
          </div>
          <div className="console__policy">
            <h3 className="console__title">What is recorded about the house rules</h3>
            <dl className="policy-grid">
              <div><dt>Attestor threshold</dt><dd>{hasValue(threshold) ? `${threshold} of ${attestorIds ?? 3} distinct active attestors` : UNAVAILABLE}</dd></div>
              <div><dt>Vault allowlist tx</dt><dd>{hasValue(allowVaultTx) ? <HashLine hash={allowVaultTx} label="vault allowlist transaction" /> : UNAVAILABLE}</dd></div>
              <div><dt>Destination allowlist tx</dt><dd>{hasValue(allowDestTx) ? <HashLine hash={allowDestTx} label="destination allowlist transaction" /> : UNAVAILABLE} · Base Sepolia (domain 6)</dd></div>
              <div>
                <dt>Paused route test</dt>
                <dd>
                  {pausedRow
                    ? <>{pausedRow ? <Badge kind="blocked">Blocked</Badge> : null} {pausedRow.hash ? <HashLine hash={pausedRow.hash} label="paused route transaction" /> : null}</>
                    : UNAVAILABLE}
                </dd>
              </div>
              <div><dt>Spending cap</dt><dd>100 USDC per route · set at deploy in scripts/deploy.mjs</dd></div>
            </dl>
          </div>
        </div>
      </div>
      <div className="console__timeline">
        <div className="console__timeline-head">
          <h3 className="console__title">Recorded route timeline</h3>
          <span className="tag-note">Replayed from deployments.json · not a new transfer</span>
        </div>
        <ol className="timeline">
          {timeline.map(([label, chain, hash, dot], i) => (
            <li className="timeline__item" key={label}>
              <span className="timeline__num">{String(i + 1).padStart(2, '0')}</span>
              <span className="timeline__label">{label}</span>
              <span className="chain-chip"><span className={`chain-dot chain-dot--${dot}`}></span>{chain}</span>
              <HashLine hash={hash} label={label.toLowerCase() + ' transaction'} />
            </li>
          ))}
        </ol>
      </div>
      <div className="console__foot">
        <p><a href="https://github.com/devshaydez/scrub#how-to-run" target="_blank" rel="noreferrer">Run it yourself: README “How to run”</a></p>
        <p className="console__note">This preview is deterministic and illustrative: it cannot connect a wallet, sign or send. The recorded policy values are real reads from the testnet record; the injected failures are simulated, not live chain results.</p>
      </div>
    </div>
  );
}

function ConsoleBody() {
  const { loading, errorDetail, retry, data, evidence } = useData();
  if (loading) return <p className="loading">Loading the workflow preview…</p>;
  if (errorDetail) return <ErrorState detail={errorDetail} onRetry={retry} />;
  if (!data || !Object.keys(headline(data)).length) {
    return <EmptyState>No headline route is recorded to illustrate a transfer request.</EmptyState>;
  }
  return <ConsoleView data={data} evidence={evidence} />;
}

export function ConsoleScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Workflow preview · illustrative, testnet only</p>
        <h1 id="console-title">Try the treasurer workflow before anything is signed.</h1>
        <p className="section__lead">Change the amount, vault, nonce, expiry, pause state or gate scenario to see how the four gates respond. It is built from the recorded testnet data, and this page cannot connect a wallet, sign or send a transfer.</p>
      </header>
      <ConsoleBody />
    </ScreenFrame>
  );
}
