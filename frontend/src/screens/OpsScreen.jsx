import { useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { CopyButton, ErrorState, HashLine, Loading } from '../components/ui.jsx';
import { useData, useUi } from '../lib/context.jsx';
import { buildAuditPacket, headline, packetCsv, readBack } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable, shortHash, fmtUsdc } from '../lib/format.js';

function downloadTextFile(name, text, type, showToast) {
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

function OpsView({ data, loaded, evidence }) {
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
  const [receiptOut, setReceiptOut] = useState('Keys never enter the browser: signing happens in ops/signer-service.mjs on your machine (env key path). Auditor role is read-only.');
  const [signing, setSigning] = useState(false);

  const [cap, setCap] = useState('');
  const [threshold, setThreshold] = useState('2');
  const [gOut, setGOut] = useState('Execute needs two-person approval and an admin transaction; this page never submits.');
  const [wOut, setWOut] = useState('Select Check recorded withdrawal evidence to read the recorded proof, wrong-proof and nullifier-reuse rows from deployments.json.');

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

  const signerReceipt = () => ({
    role: role || 'treasurer',
    org: org || 'unlabeled',
    amount,
    destination: 'base-sepolia',
    vault,
    nonce: Number(nonce),
    expiry: Number(expiry),
    attestationId: h.attestationId || '',
    remainingCap: 'unavailable (read on-chain before signing)',
    oracleAge: 'unavailable (check freshness before signing)',
    gateResults: 'preflight: node ops/preflight.mjs',
  });

  const handleReceipt = () => {
    if (!loaded) {
      setReceiptOut('deployments.json is not loaded, so no route receipt can be built.');
      return;
    }
    setReceiptOut(JSON.stringify(signerReceipt(), null, 2));
  };

  const handleSign = async () => {
    if (!loaded) {
      setReceiptOut('deployments.json is not loaded, so no route receipt can be signed.');
      return;
    }
    const receipt = signerReceipt();
    if (receipt.role === 'auditor') {
      setReceiptOut('Auditor role is read-only.');
      return;
    }
    setSigning(true);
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
      setReceiptOut(JSON.stringify(body, null, 2));
    } catch (_) {
      setReceiptOut('Signer service unavailable: run SCRUB_TREASURER_KEY=<keyfile> node ops/signer-service.mjs on your machine. No key was entered in the browser.');
    } finally {
      clearTimeout(timer);
      setSigning(false);
    }
  };

  const handleGuardrails = () => {
    const thresholdNum = Number(threshold);
    const problems = [];
    if (cap !== '' && !(Number(cap) > 0)) problems.push('cap must be positive');
    if (!Number.isFinite(thresholdNum)) problems.push('threshold must be a number');
    else if (thresholdNum < 2) problems.push('threshold below 2 removes threshold protection');
    const diff = [
      { field: 'capUsdc', from: null, to: cap !== '' && Number.isFinite(Number(cap)) ? Number(cap) : null },
      { field: 'threshold', from: null, to: Number.isFinite(thresholdNum) ? thresholdNum : null },
    ];
    setGOut(JSON.stringify({
      note: 'Current cap and threshold are not recorded in deployments.json; these proposed values are checked only.',
      diff,
      problems,
      requires: 'two-person approval, then admin transaction, then on-chain verify read-back',
    }, null, 2));
  };

  const handleWithdrawal = () => {
    if (!loaded) {
      setWOut('deployments.json is not loaded, so no withdrawal evidence can be read.');
      return;
    }
    const names = ['vault withdraw with proof', 'vault withdraw wrong proof', 'vault nullifier reuse'];
    const rows = evidence
      .filter((r) => r && names.includes(r.name))
      .map((r) => ({ name: r.name, result: orUnavailable(r.result), tx: orUnavailable(r.hash), detail: r.detail || '' }));
    setWOut(JSON.stringify({
      vault: orUnavailable(h.vault),
      positionVerifier: orUnavailable(y.positionVerifier),
      recorded: rows,
      note: 'Groth16 ownership proof + nullifier. No cooldown is recorded in deployments.json. Queue, time-to-settle and liquidity warnings are roadmap.',
    }, null, 2));
  };

  const handleDownload = (kind) => {
    if (!loaded) {
      showToast('deployments.json is not loaded');
      return;
    }
    const packet = buildAuditPacket(data);
    if (kind === 'csv') {
      downloadTextFile('scrub-audit-packet.csv', packetCsv(packet), 'text/csv', showToast);
    } else {
      downloadTextFile('scrub-audit-packet.json', JSON.stringify(packet, null, 2), 'application/json', showToast);
    }
  };

  return (
    <>
      <div className="ops-status" id="statuspage">
        <div className="summary-row">
          {items.map((it) => (
            <div className="summary-card" key={it.label}>
              <span className="summary-card__label">{it.label}</span>
              <strong className="summary-card__value">{it.value}</strong>
              <span className="summary-card__sub">{it.sub}</span>
            </div>
          ))}
        </div>
        <p className="ops-status__note">
          Recorded status: headline route {hasValue(h.supplyTx) ? 'supplied' : UNAVAILABLE}, Iris {orUnavailable(h.irisStatus)}, vault total assets {fmtUsdc(rb.totalAssets)} at Base block {orUnavailable(rb.block)}. Live checks: <code>node ops/alerts.mjs</code>. Incident history: none recorded in <code>deployments.json</code>.
        </p>
        <div className="ops-status__cmd cmd">
          <code>node ops/alerts.mjs</code>
          <CopyButton value="node ops/alerts.mjs" label="alerts command" />
        </div>
      </div>

      <div className="ops-panel ops-signer">
        <div className="ops-panel__head">
          <div>
            <h3>Signer console</h3>
            <p className="ops-panel__lead">Testnet stub: build a pre-sign receipt, then ask the local signer service to sign it. Keys stay on your machine.</p>
          </div>
          <span className="badge badge--warn">SSO-ready stub, not connected</span>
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
          <label className="field"><span>Org profile (label only)</span><input type="text" placeholder="fund name (label only)" autoComplete="organization" value={org} onChange={(e) => setOrg(e.target.value)} /></label>
          <label className="field"><span>Amount USDC</span><input type="number" inputMode="decimal" min="0" step="0.000001" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="field"><span>Vault</span><input type="text" spellCheck="false" autoComplete="off" value={vault} onChange={(e) => setVault(e.target.value)} /></label>
          <label className="field"><span>Nonce</span><input type="number" min="0" step="1" value={nonce} onChange={(e) => setNonce(e.target.value)} /></label>
          <label className="field"><span>Expiry (unix seconds)</span><input type="number" step="1" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
        </div>
        <div className="ops-actions">
          <button className="btn btn--secondary" type="button" onClick={handleReceipt}>Show pre-sign receipt</button>
          <button className="btn btn--primary" type="button" onClick={handleSign} disabled={signing}>{signing ? 'Signing via local service...' : 'Sign via local signer service'}</button>
        </div>
        <pre className="ops-out" aria-live="polite">{receiptOut}</pre>
        <p className="ops-panel__note">The local service listens on 127.0.0.1:8787 and accepts POST /sign-route; only the treasurer role may sign. Run it with <code>SCRUB_TREASURER_KEY=&lt;keyfile&gt; node ops/signer-service.mjs</code>. The org profile is a label only; SSO is roadmap.</p>
      </div>

      <div className="ops-grid">
        <article className="ops-panel" id="guardrails-panel">
          <div className="ops-panel__head"><h3>Guardrails change</h3><span className="badge badge--neutral">Simulate only</span></div>
          <p className="ops-panel__lead">Simulate, diff and check proposed cap and threshold changes before any admin transaction. Current cap and threshold are not recorded in deployments.json.</p>
          <div className="ops-form-grid ops-form-grid--two">
            <label className="field"><span>Proposed cap USDC</span><input type="number" min="0" step="0.01" placeholder="e.g. 25" value={cap} onChange={(e) => setCap(e.target.value)} /></label>
            <label className="field"><span>Proposed threshold</span><input type="number" min="0" step="1" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
          </div>
          <div className="ops-actions"><button className="btn btn--secondary btn--sm" type="button" onClick={handleGuardrails}>Simulate diff</button></div>
          <pre className="ops-out" aria-live="polite">{gOut}</pre>
        </article>

        <article className="ops-panel" id="withdrawal-panel">
          <div className="ops-panel__head"><h3>Withdrawal</h3><span className="badge badge--neutral">Evidence check</span></div>
          <p className="ops-panel__lead">Position proof + nullifier withdrawal: prove ownership of a commitment position without revealing which depositor owns it; the nullifier stops reuse. Queue, time-to-settle and liquidity warnings are roadmap.</p>
          <div className="ops-actions"><button className="btn btn--secondary btn--sm" type="button" onClick={handleWithdrawal}>Check recorded withdrawal evidence</button></div>
          <pre className="ops-out" aria-live="polite">{wOut}</pre>
        </article>

        <article className="ops-panel" id="audit-panel">
          <div className="ops-panel__head"><h3>Audit packet</h3><span className="badge badge--neutral">JSON and CSV</span></div>
          <p className="ops-panel__lead">Route receipt, hashes and verifier command, generated in your browser from deployments.json. Full export: <code>node ops/audit-packet.mjs</code>.</p>
          <div className="ops-actions">
            <button className="btn btn--secondary btn--sm" type="button" onClick={() => handleDownload('json')}>Download JSON</button>
            <button className="btn btn--secondary btn--sm" type="button" onClick={() => handleDownload('csv')}>Download CSV</button>
          </div>
          <p className="ops-panel__note">The download contains the route ID, step hashes, fees, vault final state, attacks, test totals and the verify command. No new data is invented.</p>
        </article>
      </div>
    </>
  );
}

function OpsBody() {
  const { loading, errorDetail, retry, data, evidence } = useData();
  if (loading) return <div className="ops-status"><Loading>Loading recorded status…</Loading></div>;
  if (errorDetail) return <div className="ops-status"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  return <OpsView data={data} loaded={Boolean(data)} evidence={evidence} />;
}

export function OpsScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Operations desk</p>
        <h1 id="ops-title">The working testnet tools, close to the transfer.</h1>
        <p className="section__lead">Working testnet versions of the signer console, guardrails check, withdrawal evidence check and audit packet. They read the recorded deployment; only the signer console attempts a local call, and keys never enter the browser.</p>
      </header>
      <OpsBody />
    </ScreenFrame>
  );
}
