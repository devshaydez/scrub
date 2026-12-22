import { ScreenFrame, RouteLink } from '../components/ScreenFrame.jsx';
import { CopyButton, ExtIcon, ErrorState, EmptyState } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline, pegLive } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, fmtInt, shortHash } from '../lib/format.js';

function ProofStrip() {
  const { loading, errorDetail, retry, data, attacks } = useData();
  if (loading) return <div className="proof-strip" aria-label="Proof points from deployments.json"><p className="loading">Loading proof points…</p></div>;
  if (errorDetail) return <div className="proof-strip" aria-label="Proof points from deployments.json"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  const h = headline(data);
  const tests = data?.tests || {};
  const stepCount = ['attestTx', 'burnTx', 'mintTx', 'creditTx', 'supplyTx'].filter((k) => hasValue(h[k])).length;
  const routeId = hasValue(h.routeId) ? String(h.routeId) : '';
  const testParts = [
    hasValue(tests.contract) ? `${tests.contract} contract` : '',
    hasValue(tests.cli) ? `${tests.cli} CLI` : '',
    hasValue(tests.circuit) ? `${tests.circuit} circuit` : '',
    hasValue(tests.evm) ? `${tests.evm} EVM` : '',
    hasValue(tests.ops) ? `${tests.ops} ops` : '',
  ].filter(Boolean).join(' · ');
  if (!Object.keys(h).length && !hasValue(tests.total)) {
    return <div className="proof-strip" aria-label="Proof points from deployments.json"><EmptyState>No headline figures are recorded in deployments.json yet.</EmptyState></div>;
  }
  return (
    <div className="proof-strip" id="proof-strip" aria-label="Proof points from deployments.json">
      <div className="proof-stat">
        <span className="proof-stat__label">Bad transfers blocked</span>
        <strong className="proof-stat__value">{attacks.length ? `${attacks.length} of ${attacks.length}` : UNAVAILABLE}</strong>
        <span className="proof-stat__sub">
          {attacks.length ? 'proof, prices, signatures and rules' : UNAVAILABLE} · <RouteLink className="textlink" to="/attacks">see the cards</RouteLink>
        </span>
      </div>
      <div className="proof-stat">
        <span className="proof-stat__label">Automated tests passing</span>
        <strong className="proof-stat__value">{hasValue(tests.total) ? fmtInt(tests.total) : UNAVAILABLE}</strong>
        <span className="proof-stat__sub">{testParts || UNAVAILABLE}</span>
      </div>
      <div className="proof-stat">
        <span className="proof-stat__label">One route ID{stepCount ? ` · ${stepCount} steps` : ''}</span>
        {routeId ? (
          <strong className="proof-stat__value proof-stat__value--hash">
            <span className="hashline">
              <code className="mono">{shortHash(routeId)}</code>
              <CopyButton value={routeId} label="route ID" />
            </span>
          </strong>
        ) : (
          <strong className="proof-stat__value">{UNAVAILABLE}</strong>
        )}
        <span className="proof-stat__sub">{stepCount ? 'Attest, burn, mint, credit and supply under the same ID' : 'No single route ID is recorded'}</span>
      </div>
      <div className="proof-stat">
        <span className="proof-stat__label">Verify it yourself</span>
        <strong className="proof-stat__value">One command</strong>
        <span className="proof-stat__sub">No keys, no funds · <RouteLink className="textlink" to="/verify">see what it checks</RouteLink></span>
      </div>
    </div>
  );
}

export function ProblemScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} tight onOpenIndex={onOpenIndex}>
      <div className="problem-grid">
        <div className="problem">
          <p className="eyebrow">The problem</p>
          <h1 id="problem-title">Today the checks live outside the money.</h1>
          <ul className="problem__lines">
            <li><span>01</span>A fund emails a reserves report as a PDF.</li>
            <li><span>02</span>Someone checks prices by hand. Someone signs off.</li>
            <li><span>03</span>Only then does operations send the money. Unchecked by the contract, unverifiable afterwards.</li>
          </ul>
        </div>
        <aside className="problem-stat" aria-label="Market context from RedStone Research">
          <p className="eyebrow">The gap</p>
          <p className="problem-stat__pair"><strong>$3.56B</strong> of tokenized real-world assets sits on Stellar.</p>
          <p className="problem-stat__pair"><strong>0.1%</strong> is used as DeFi collateral.</p>
          <p className="problem-stat__source">Source: <a className="textlink" href="https://www.redstone.finance/research/next-phase-rwa-stellar-2026/" target="_blank" rel="noopener">RedStone Research, data of 16 Oct 2026 <ExtIcon /></a></p>
        </aside>
      </div>

      <div className="compare" aria-label="Manual sign-off compared with Scrub">
        <div className="compare__col compare__col--before">
          <p className="eyebrow">Before · manual sign-off</p>
          <h3>Checks sit outside the money.</h3>
          <ul className="compare__list">
            <li>A PDF reserves report is emailed and read by people.</li>
            <li>Prices are checked by hand; a treasurer signs off separately.</li>
            <li>Operations sends the money; nothing enforces the checks afterwards.</li>
          </ul>
        </div>
        <div className="compare__col compare__col--after">
          <p className="eyebrow">With Scrub · enforced route</p>
          <h3>Every check is part of the transfer.</h3>
          <ul className="compare__list">
            <li>Attestors sign the reserves report and a proof binds it to the route.</li>
            <li>USDC/USD feeds must be fresh and in band; BTC/USD feeds must agree.</li>
            <li>The treasurer signs the exact amount, destination, vault, nonce and expiry; the router applies caps, allowlists and the emergency stop.</li>
            <li>Only then does USDC burn through Circle CCTP, mint into the Base vault and supply to Aave v3 under one route ID.</li>
          </ul>
          <RouteLink className="textlink" to="/how">See all six steps</RouteLink>
        </div>
      </div>

      <ProofStrip />

      <div className="landing-block">
        <div className="landing-block__head">
          <h3>How it works in six steps</h3>
          <RouteLink className="textlink" to="/how">See how it works</RouteLink>
        </div>
        <ol className="mini-steps">
          <li><RouteLink to="/how"><span>01</span>Attestors sign the report</RouteLink></li>
          <li><RouteLink to="/how"><span>02</span>Reserves proof verified</RouteLink></li>
          <li><RouteLink to="/how"><span>03</span>Prices checked</RouteLink></li>
          <li><RouteLink to="/how"><span>04</span>Treasurer signs the transfer</RouteLink></li>
          <li><RouteLink to="/how"><span>05</span>House rules applied</RouteLink></li>
          <li><RouteLink to="/how"><span>06</span>USDC moves via Circle CCTP</RouteLink></li>
        </ol>
      </div>

      <div className="landing-block" id="who">
        <div className="landing-block__head">
          <h3>Who it's for</h3>
          <span className="tag-note">Illustrative, no customers claimed</span>
        </div>
        <div className="who-grid">
          <article className="who-card">
            <div className="who-card__top">
              <h4>Fund treasurer</h4>
              <span className="badge badge--neutral">Illustrative</span>
            </div>
            <p>A tokenized fund holding BTC reserves and issuing USDC shares, moving USDC from Stellar to a yield venue on Base, today waiting on a PDF sign-off chain.</p>
          </article>
          <article className="who-card">
            <div className="who-card__top">
              <h4>Protocol treasury</h4>
              <span className="badge badge--neutral">Illustrative</span>
            </div>
            <p>A protocol or DAO treasury holding USDC on Stellar that wants every outflow to pass signer, price and spending rules before money leaves.</p>
          </article>
        </div>
        <p className="who-note">Illustrative profiles, not customers. No customers or traction are claimed. Business model, context only: the fund would pay per transfer or a small fee on volume.</p>
      </div>

      <div className="different">
        <p className="eyebrow">How it's different</p>
        <p className="different__quote">Chainlink Proof of Reserve and DIA publish reserve data for people to look at. Scrub enforces it: the transfer itself refuses to run unless the proof, signatures, prices and rules all pass.</p>
      </div>

      <div className="limits-teaser">
        <h3>Honest limits</h3>
        <ul className="limits-teaser__list">
          <li>Testnet only, small test amounts, no audit.</li>
          <li>The attestors still attest. Scrub makes their report enforceable and auditable, not trustless solvency.</li>
          <li>Not quantum-private: signatures are post-quantum, the reserves proof is not.</li>
          <li>No customers or traction are claimed.</li>
        </ul>
        <RouteLink className="textlink" to="/limits">Read all honest limits</RouteLink>
      </div>
    </ScreenFrame>
  );
}
