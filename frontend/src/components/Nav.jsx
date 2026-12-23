import { useEffect, useRef } from 'react';
import { MARKETING_SCREENS } from '../screens.js';

export function Nav({ screen, sheetOpen, setSheetOpen }) {
  const toggleRef = useRef(null);
  const sheetRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && sheetOpen) {
        setSheetOpen(false);
        if (toggleRef.current && window.innerWidth <= 920) toggleRef.current.focus();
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
          <div className="nav__brand-group">
            <a className="brand" href="#/" aria-label="Scrub, back to overview" onClick={close}>
              <span className="brand__name">Scrub</span>
            </a>
          </div>

          <nav className="nav__links" aria-label="Primary navigation">
            {MARKETING_SCREENS.map((item) => {
              const active = item.id === screen.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.path}`}
                  className={active ? 'is-active' : ''}
                  aria-current={active ? 'page' : undefined}
                  onClick={close}
                >
                  {item.navLabel}
                </a>
              );
            })}
          </nav>

          <div className="nav__actions">
            <a className="nav__cta" href="#/demo" onClick={close}>Launch Demo</a>
            <button
              ref={toggleRef}
              type="button"
              className="nav__toggle"
              aria-expanded={sheetOpen}
              aria-controls="nav-sheet"
              aria-label={sheetOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setSheetOpen((v) => !v)}
            >
              <span></span>
              <span></span>
              <span></span>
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
      />

      <div className="nav__sheet" id="nav-sheet" hidden={!sheetOpen} ref={sheetRef}>
        <nav aria-label="Mobile navigation">
          <div className="nav__sheet-head">
            <span className="brand">
              <span className="brand__name">Scrub</span>
            </span>
            <button
              type="button"
              className="nav__sheet-close"
              aria-label="Close navigation menu"
              onClick={() => {
                setSheetOpen(false);
                if (toggleRef.current) toggleRef.current.focus();
              }}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <p className="nav__sheet-note">
            Public testnets only · no real funds
          </p>
          <ul className="nav__sheet-list">
            {MARKETING_SCREENS.map((s) => {
              const active = s.id === screen.id;
              return (
                <li key={s.id}>
                  <a
                    className={`nav__sheet-link${active ? ' is-active' : ''}`}
                    href={`#${s.path}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={close}
                  >
                    <span className="nav__sheet-link-main">
                      <span className="nav__sheet-num">{s.num}</span>
                      <span>{s.name}</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
          <div className="nav__sheet-foot">
            <a className="btn btn--primary btn--full" href="#/demo" onClick={close}>Launch Demo</a>
            <a className="btn btn--secondary btn--full" href="https://github.com/devshaydez/scrub" target="_blank" rel="noopener">
              GitHub Repository
            </a>
          </div>
        </nav>
      </div>
    </>
  );
}
