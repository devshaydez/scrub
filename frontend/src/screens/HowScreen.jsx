import { ScreenFrame, RouteLink } from '../components/ScreenFrame.jsx';
import { ErrorState, EmptyState, HashLine, Loading, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline, pegLive, policyBlockedCount } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable, first, fmtPeg } from '../lib/format.js';

function SixSteps() {
  const { loading, errorDetail, retry, data, attacks } = useData();
  if (loading) return <ol className="six-steps"><li className="loading">Loading the six steps…</li></ol>;
  if (errorDetail) return <ol className="six-steps"><li><ErrorState detail={errorDetail} onRetry={retry} /></li></ol>;
  if (!data) return null;
  const h = headline(data);
  const { pg, live } = pegLive(data);
  const pegReadings = Array.isArray(live.peg_readings) ? live.peg_readings : [];
  const pegText = pegReadings
    .map((r) => `${r.source}: ${fmtPeg(r.price)}${r.agrees === false ? ' (out of band)' : ''}`)
    .join(' · ');
  const band = pg.band || data?.oracles?.pegGate?.bandBps
    ? String(pg.band || `${data.oracles.pegGate.bandBps} bps band`)
    : UNAVAILABLE;
  const agree = first(live.agree_count);
  const readingCount = Array.isArray(live.readings) ? live.readings.length : null;
  const policyCount = policyBlockedCount(attacks);
  const hasAttack = (name) => attacks.some((a) => a.name === name);

  if (!Object.keys(h).length) {
    return <ol className="six-steps"><li><EmptyState>No headline route is recorded in deployments.json yet.</EmptyState></li></ol>;
  }

  const steps = [
    {
      title: 'Attestors sign',
      desc: 'Attestors sign the reserves report. At least two of three must sign.',
      gate: 'Signatures',
      gateStep: 'steps 1 and 4',
      ev: (
        <>Epoch {orUnavailable(h.epoch)} attestation accepted · <HashLine hash={h.attestTx} label="attestation transaction" /></>
      ),
    },
    {
      title: 'Proof of reserves',
      desc: 'A cryptographic proof shows reserves cover what the fund owes for that exact report, without revealing balances.',
      gate: 'Proof',
      gateStep: 'step 2',
      ev: (
        <>Report <HashLine hash={h.reportCommitment} label="report commitment" explorer={false} /> · reserves-below-liabilities attempt {hasAttack('reserves below liabilities') ? 'refused at proving time' : 'not recorded'}</>
      ),
    },
    {
      title: 'Price feeds checked',
      desc: 'Price feeds are checked: USDC is worth $1 on two independent feeds, and BTC valuation must be agreed by at least two of three feeds.',
      gate: 'Prices',
      gateStep: 'step 3',
      ev: <>BTC/USD {hasValue(agree) ? `${agree} of ${readingCount ?? 3} feeds agreed at attest (rule: at least 2 of 3)` : UNAVAILABLE} · USDC/USD {pegText || UNAVAILABLE} · band {band}</>,
    },
    {
      title: 'Treasurer signs',
      desc: 'The treasurer signs the exact transfer (amount, destination, expiry) using post-quantum signatures.',
      gate: 'Signatures',
      gateStep: 'steps 1 and 4',
      ev: <>Route nonce {orUnavailable(h.nonce)} · expiry enforced · altered signature {hasAttack('flipped treasurer signature') ? 'refused' : UNAVAILABLE}</>,
    },
    {
      title: 'House rules',
      desc: 'House rules apply: spending cap, approved destinations only, emergency stop.',
      gate: 'Rules',
      gateStep: 'step 5',
      ev: <>{hasValue(policyCount) ? policyCount : UNAVAILABLE} policy attempts refused in the attack lab (cap, replay, expiry, pause, destination, vault)</>,
    },
    {
      title: 'USDC moves',
      desc: 'Only then does USDC move via Circle CCTP to a Base vault supplied to Aave v3.',
      gate: 'All four gates',
      gateStep: 'passed',
      ev: <>Burn <HashLine hash={h.burnTx} label="burn transaction" /> · Mint <HashLine hash={h.mintTx} label="mint transaction" /> · Supply <HashLine hash={h.supplyTx} label="supply transaction" /></>,
    },
  ];

  return (
    <ol className="six-steps" id="six-steps">
      {steps.map((s, i) => (
        <li className="step-card" key={s.title}>
          <div className="step-card__top">
            <span className="step-card__num">{String(i + 1).padStart(2, '0')}</span>
            <RouteLink className="gate-chip" to="/gates">{s.gate} <span>{s.gateStep}</span></RouteLink>
          </div>
          <h3 className="step-card__title">{s.title}</h3>
          <p className="step-card__desc">{s.desc}</p>
          <p className="step-card__ev">{s.ev}</p>
        </li>
      ))}
    </ol>
  );
}

export function HowScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">How it works</p>
        <h1 id="how-title">Six steps stand between the treasury and the money.</h1>
        <p className="section__lead">Every rule is enforced by the transfer itself, not by a person signing off. If any one check fails, nothing moves.</p>
      </header>

      <div className="how-overview">
        <ol className="flow" aria-label="Route overview: Stellar, Circle CCTP, vault on Base, Aave v3">
          <li className="flow__node"><span className="flow__chain">Stellar</span><strong>Treasury &amp; router</strong><span>Checks pass here before anything moves</span></li>
          <li className="flow__arrow" aria-hidden="true"><span>Circle CCTP</span><i></i></li>
          <li className="flow__node"><span className="flow__chain">Base</span><strong>Vault</strong><span>Receives the minted USDC under one route ID</span></li>
          <li className="flow__arrow" aria-hidden="true"><span>Same vault</span><i></i></li>
          <li className="flow__node"><span className="flow__chain">Aave v3</span><strong>Yield venue</strong><span>Supplied USDC earns interest</span></li>
        </ol>
        <aside className="flow-note">
          <span className="badge badge--neutral">Audit trail, no money moves</span>
          <p>Axelar and LayerZero carry the same route ID as an audit trail. No money moves over them; Circle CCTP moves the USDC.</p>
        </aside>
      </div>

      <SixSteps />

      <div className="gatemap" aria-label="The four gates behind these steps">
        <span className="gatemap__label">The four gates behind these steps</span>
        <RouteLink className="gate-chip" to="/gates">Proof <span>step 2</span></RouteLink>
        <RouteLink className="gate-chip" to="/gates">Prices <span>step 3</span></RouteLink>
        <RouteLink className="gate-chip" to="/gates">Signatures <span>steps 1 and 4</span></RouteLink>
        <RouteLink className="gate-chip" to="/gates">Rules <span>step 5</span></RouteLink>
      </div>

      <Tech summary="Technical detail: built on Stellar's own primitives" className="tech--block">
        <p>Built on Stellar&rsquo;s own primitives: Soroban&rsquo;s native ML-DSA-65 signature verification (CAP-87), BN254 host functions for on-chain Groth16 proof verification, and Circle CCTP on Stellar.</p>
      </Tech>
    </ScreenFrame>
  );
}
