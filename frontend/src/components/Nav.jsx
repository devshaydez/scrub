import { useEffect, useRef } from 'react';
import { SCREENS } from '../screens.js';

const GROUPS = ['Start', 'How it works', 'Live proof', 'Evidence', 'Operations'];

const navItems = [
  { id: 'problem', label: 'The problem', to: '/problem', match: ['problem'] },
  { id: 'how', label: 'How it works', to: '/how', match: ['how', 'gates'] },
  { id: 'route', label: 'Live proof', to: '/route', match: ['route', 'vault'] },
  { id: 'attacks', label: 'Report', to: '/attacks', match: ['attacks', 'contracts', 'evidence', 'build', 'errors', 'verify', 'ops', 'limits', 'faq', 'console'] },
];

export function Nav({ screen, sheetOpen, setSheetOpen }) {
  const toggleRef = useRef(null);
  const sheetRef = useRef(null);
  const cta =
    ['cover', 'problem', 'how', 'gates'].includes(screen.id)
      ? { label: 'See a live route', to: '/route' }
      : ['route', 'vault'].includes(screen.id)
        ? { label: 'Verify it yourself', to: '/verify' }
        : { label: 'Back to the cover', to: '/' };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && sheetOpen) {
        setSheetOpen(false);
        if (toggleRef.current && window.innerWidth <= 860) toggleRef.current.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheetOpen, setSheetOpen]);

  useEffect(() => {
    document.body.classList.toggle('menu-open', sheetOpen);
    if (sheetOpen && sheetRef.current) {
      const first = sheetRef.current.querySelector('a');
      if (first) first.focus();
    }
  }, [sheetOpen]);

  useEffect(() => () => document.body.classList.remove('menu-open'), []);

  const close = () => setSheetOpen(false);

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById('main');
          if (main) {
            main.focus();
            main.scrollIntoView();
          }
        }}
      >
        Skip to content
      </a>
      <header className="nav" id="site-nav">
        <div className="wrap nav__inner">
          <a className="brand" href="#/" aria-label="Scrub, back to the cover" onClick={close}>
            <span className="brand__badge">
              <svg className="brand__mark" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="7" fill="#111111" />
                <path d="M8 10.5h16M8 16h9.5M8 21.5h16" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="square" />
                <circle cx="23.5" cy="16" r="2.3" fill="#6fe3a4" />
              </svg>
            </span>
            <span className="brand__name">Scrub</span>
          </a>
          <nav className="nav__links" aria-label="Screens">
            {navItems.map((item) => {
              const active = item.match.includes(screen.id);
              return (
                <a
                  key={item.id}
                  href={`#${item.to}`}
                  className={active ? 'is-active' : ''}
                  aria-current={active ? 'page' : undefined}
                  onClick={close}
                >
                  {item.label}
                </a>
              );
            })}
            <button
              type="button"
              className={`nav__screens${sheetOpen ? ' is-active' : ''}`}
              aria-expanded={sheetOpen}
              aria-controls="nav-sheet"
              onClick={() => setSheetOpen((v) => !v)}
            >
              Screens
            </button>
          </nav>
          <div className="nav__actions">
            <a className="nav__cta" href={`#${cta.to}`} onClick={close}>{cta.label}</a>
            <button
              className="nav__toggle"
              type="button"
              aria-expanded={sheetOpen}
              aria-controls="nav-sheet"
              aria-label={sheetOpen ? 'Close menu' : 'Open menu'}
              ref={toggleRef}
              onClick={() => setSheetOpen((v) => !v)}
            >
              <span></span><span></span><span></span>
            </button>
          </div>
        </div>
      </header>

      <div
        className="nav__overlay"
        id="nav-overlay"
        hidden={!sheetOpen}
        onClick={() => {
          setSheetOpen(false);
          if (toggleRef.current) toggleRef.current.focus();
        }}
      ></div>

      <div className="nav__sheet" id="nav-sheet" hidden={!sheetOpen} ref={sheetRef}>
        <nav aria-label="All screens">
          <p className="nav__sheet-note"><span className="net-badge">Testnet</span> Public testnets only · no real funds</p>
          {GROUPS.map((group) => (
            <div className="nav__sheet-group" key={group}>
              <p className="nav__sheet-heading">{group}</p>
              {SCREENS.filter((s) => s.group === group).map((s) => {
                const active = s.id === screen.id;
                return (
                  <a
                    key={s.id}
                    className={`nav__sheet-link${active ? ' is-active' : ''}`}
                    href={`#${s.path}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={close}
                  >
                    <span className="nav__sheet-num">{s.num}</span> {s.id === 'cover' ? 'Cover' : s.name}
                  </a>
                );
              })}
            </div>
          ))}
          <a className="btn btn--primary nav__sheet-cta" href="#/console" onClick={close}>Open the console</a>
          <a className="nav__repo" href="https://github.com/devshaydez/scrub" target="_blank" rel="noopener">
            GitHub repository
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6" /></svg>
          </a>
        </nav>
      </div>
    </>
  );
}
