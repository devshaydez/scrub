import { MARKETING_SCREENS } from '../screens.js';
import { ExtIcon } from './ui.jsx';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap site-footer__inner">
        <div className="site-footer__brand">
          <a className="brand brand--footer" href="#/">
            <span className="brand__name">Scrub</span>
          </a>
          <p className="site-footer__note">
            Proof-gated cross-chain treasury router on Stellar testnet. Read-only evidence interface backed by <code>deployments.json</code>. Small test amounts, no audit, no customers claimed.
          </p>
        </div>

        <nav className="site-footer__col" aria-label="Screens">
          <p className="site-footer__heading">Showcase</p>
          <ul>
            {MARKETING_SCREENS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.path}`}>{s.name}</a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="site-footer__col">
          <p className="site-footer__heading">Evidence &amp; Source</p>
          <ul>
            <li>
              <a href="https://github.com/devshaydez/scrub" target="_blank" rel="noopener">
                GitHub Repository <ExtIcon />
              </a>
            </li>
            <li>
              <a href="https://github.com/devshaydez/scrub/blob/main/README.md" target="_blank" rel="noopener">
                README.md <ExtIcon />
              </a>
            </li>
            <li>
              <a href="https://github.com/devshaydez/scrub/blob/main/STATUS.md" target="_blank" rel="noopener">
                STATUS.md <ExtIcon />
              </a>
            </li>
            <li>
              <a href="../deployments.json" target="_blank" rel="noopener">
                deployments.json <ExtIcon />
              </a>
            </li>
            <li>
              <a href="../errors.json" target="_blank" rel="noopener">
                errors.json <ExtIcon />
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="wrap site-footer__bar">
        <span>Built for Stellar Hacks: Full Orbit · Testnet only · MIT License</span>
        <span>All live metrics read from recorded public chain data</span>
      </div>
    </footer>
  );
}
