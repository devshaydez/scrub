import { Backdrop } from '../components/Backdrop.jsx';
import { CopyButton } from '../components/ui.jsx';
import { VERIFY_COMMAND } from '../lib/derive.js';

const coverRows = [
  { num: '02', label: 'The problem', to: '/problem' },
  { num: '03', label: 'How it works', to: '/how' },
  { num: '04', label: 'Gate inspector', to: '/gates' },
  { num: '05', label: 'Live route', to: '/route' },
  { num: '06', label: 'Vault and yield', to: '/vault' },
  { num: '07', label: 'Attack lab', to: '/attacks' },
  { num: '12', label: 'Verify it yourself', to: '/verify' },
  { num: '16', label: 'Workflow preview', to: '/console' },
];

export function CoverScreen({ onOpenIndex }) {
  return (
    <section className="cover" id="overview" aria-labelledby="cover-title">
      <Backdrop />
      <div className="cover__content">
        <div className="cover__copy">
          <h1 id="cover-title" className="cover__title">
            Money that refuses to move<br />unless the reserves are proven.
          </h1>
          <p className="cover__lead">
            Scrub checks reserves, prices and signatures on-chain before any USDC leaves the treasury. If a check fails, nothing moves.
          </p>
          <div className="hero-command" aria-label="Verify the recorded route with one command">
            <span className="hero-command__label">Verify the recorded route yourself</span>
            <div className="hero-command__row">
              <code className="hero-command__code">{VERIFY_COMMAND}</code>
              <CopyButton value={VERIFY_COMMAND} label="verify command" />
            </div>
          </div>
          <div className="cover__actions">
            <a className="cover-btn" href="#/route">See a live route</a>
            <a className="cover-btn cover-btn--ghost" href="#/verify">Verify it yourself</a>
          </div>
        </div>

        <div className="cover-panel">
          <div className="cover-panel__card">
            <div className="cover-panel__top">
              <div className="cover-panel__intro">
                <p className="cover-panel__eyebrow">Screen 01 / 16 · What does Scrub do?</p>
                <h2 className="cover-panel__title">Checks that travel<br />with the transfer</h2>
              </div>
              <p className="cover-panel__body">
                A treasury router where every USDC transfer must pass proof, price, signature and policy checks before it moves, from Stellar to a vault on Base that earns yield in Aave v3.
              </p>
            </div>
            <div className="cover-panel__rule" aria-hidden="true"></div>
            <nav className="cover-rows" aria-label="Key screens">
              {coverRows.map((row) => (
                <a className="cover-row" href={`#${row.to}`} key={row.to}>
                  <span className="cover-row__text">
                    <span className="cover-row__num">{row.num}</span>
                    <span className="cover-row__slash">/</span>
                    <span className="cover-row__label">{row.label}</span>
                  </span>
                </a>
              ))}
              <button className="cover-row cover-row--all" type="button" onClick={onOpenIndex}>
                <span className="cover-row__text">
                  <span className="cover-row__num">16</span>
                  <span className="cover-row__slash">/</span>
                  <span className="cover-row__label">All screens</span>
                </span>
              </button>
            </nav>
          </div>
        </div>
      </div>
    </section>
  );
}
