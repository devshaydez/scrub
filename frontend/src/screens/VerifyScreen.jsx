import { useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { Badge, CmdLine, CopyButton, ErrorState } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { VERIFY_COMMAND } from '../lib/derive.js';
import { liveCheckSpecs, runLiveSpecs } from '../lib/live.js';

function LiveChecks() {
  const { loading, errorDetail, retry, data } = useData();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    if (running) return;
    if (!data) {
      setResult({ error: errorDetail || 'deployments.json is not loaded, so there are no recorded hashes to check.' });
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

  return (
    <div className="live-verify" id="live-checks">
      <div className="live-verify__head">
        <div className="live-verify__copy">
          <p className="eyebrow">Live browser check</p>
          <h3>Run the read-only checks from this page.</h3>
          <p className="live-verify__lead">Reads public Stellar testnet and Base Sepolia RPCs directly from your browser: RPC health, the two Stellar transactions, the vault contract and the three Base Sepolia transactions. No keys, nothing signed or sent.</p>
        </div>
        <button className="btn btn--primary" type="button" onClick={run} disabled={running || loading} aria-busy={running}>
          {running ? 'Checking…' : result && result.results ? 'Run again' : 'Run live checks'}
        </button>
      </div>
      <div className="live-verify__out" aria-live="polite" aria-busy={running}>
        {result?.error ? (
          <div className="state state--error" role="alert">
            <span className="state__title">Unavailable</span> {result.error}{' '}
            <button className="textlink state__retry" type="button" onClick={retry}>Try again</button>
          </div>
        ) : result?.pending ? (
          <ul className="live-checks">
            {result.pending.map((label) => (
              <li className="live-check" key={label}>
                <span className="live-check__label">{label}</span>
                <Badge kind="neutral">Checking</Badge>
              </li>
            ))}
          </ul>
        ) : result?.results ? (
          <>
            <div className="live-verify__summary">
              <span className="live-verify__tally">
                {result.passed} passed{result.failed ? ` · ${result.failed} failed` : ''}{result.unreachable ? ` · ${result.unreachable} unreachable` : ''}
              </span>
              <span className="muted">Checked at {result.when}</span>
              <button className="textlink" type="button" onClick={run} disabled={running}>Run again</button>
            </div>
            <ul className="live-checks">
              {result.results.map((r, i) => (
                <li className={`live-check live-check--${r.ok ? 'pass' : r.unreachable ? 'unknown' : 'fail'}`} key={result.specs[i].label}>
                  <span className="live-check__label">{result.specs[i].label}</span>
                  <Badge kind={r.ok ? 'pass' : r.unreachable ? 'neutral' : 'blocked'}>
                    {r.ok ? 'Passed' : r.unreachable ? 'Unreachable' : 'Failed'}
                  </Badge>
                  <span className="live-check__detail">{r.detail}</span>
                </li>
              ))}
            </ul>
            <p className="live-verify__note">Read-only calls to public RPCs. A public endpoint can be rate-limited or down; the CLI check is the fallback.</p>
            <CmdLine text="node cli/bin/scrub.js verify" label="verify command" />
          </>
        ) : (
          <p className="state state--empty">Not run yet. Select “Run live checks” to query public RPCs from this browser.</p>
        )}
      </div>
    </div>
  );
}

export function VerifyScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Verify it yourself</p>
        <h1 id="verify-title">Re-check everything with one command.</h1>
        <p className="section__lead">No keys, no funds, about a minute. The command reads public Stellar and Base Sepolia data and prints one pass or fail per check.</p>
      </header>

      <div className="verify-grid">
        <div className="verify-main">
          <p className="code-label">Copy and paste into a terminal</p>
          <div className="cmd cmd--big">
            <code id="verify-command">{VERIFY_COMMAND}</code>
            <CopyButton value={VERIFY_COMMAND} label="verify command" />
          </div>
          <p className="verify-note">Sample output is not shown here because no recorded verify result is stored in <code>deployments.json</code>; the block is omitted rather than mocked.</p>
        </div>

        <div className="verify-side">
          <h3 className="verify-subtitle">Three steps</h3>
          <ol className="verify-steps">
            <li><span>1</span><p><strong>Install Node 24.</strong> Nothing else is needed for the check.</p></li>
            <li><span>2</span><p><strong>Paste the command.</strong> It clones the repository and installs the command-line dependencies.</p></li>
            <li><span>3</span><p><strong>Read one pass or fail per check.</strong> No keys, no funds, public data only.</p></li>
          </ol>
          <h3 className="verify-subtitle">What it checks</h3>
          <ul className="verify-checks">
            <li>The deployed router on Stellar testnet</li>
            <li>The stored attestation and route</li>
            <li>The vault state on Base Sepolia</li>
            <li>Public data only; nothing is signed or sent</li>
          </ul>
        </div>
      </div>

      <LiveChecks />
    </ScreenFrame>
  );
}
