import { SCREENS, TOTAL_SCREENS, screenIndex } from '../screens.js';

export function RouteLink({ to, className = '', children, ...rest }) {
  return (
    <a href={`#${to}`} className={className} {...rest}>
      {children}
    </a>
  );
}

export function ScreenFrame({ screen, alt = false, tight = false, children, onOpenIndex }) {
  const index = screenIndex(screen.id);
  const prev = index > 0 ? SCREENS[index - 1] : null;
  const next = index >= 0 && index < SCREENS.length - 1 ? SCREENS[index + 1] : null;
  const className = `section${alt ? ' section--alt' : ''}${tight ? ' section--tight' : ''}`;
  const total = String(TOTAL_SCREENS).padStart(2, '0');
  return (
    <section className={className} id={screen.elementId} aria-labelledby={`${screen.id}-title`} style={{ counterReset: `chapter ${index}` }}>
      <div className="wrap">
        <div className="screen-bar">
          <span className="screen-bar__num">Screen {screen.num} / {total}</span>
          <span className="screen-bar__line" aria-hidden="true"></span>
          <span className="screen-bar__name">{screen.name}</span>
        </div>
        {children}
        <nav className="screen-nav screen-nav--three" aria-label="Screen navigation">
          {prev ? (
            <RouteLink to={prev.path} className="screen-nav__link" rel="prev">
              <span>Previous screen</span>{prev.name}
            </RouteLink>
          ) : <span />}
          <button className="screen-nav__index" type="button" onClick={onOpenIndex}>
            <span>All screens</span>{screen.num} / {total}
          </button>
          {next ? (
            <RouteLink to={next.path} className="screen-nav__link screen-nav__link--next" rel="next">
              <span>Next screen</span>{next.name}
            </RouteLink>
          ) : <span />}
        </nav>
      </div>
    </section>
  );
}
