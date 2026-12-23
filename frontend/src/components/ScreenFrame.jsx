import { MARKETING_SCREENS, TOTAL_MARKETING_SCREENS, marketingScreenIndex } from '../screens.js';

export function RouteLink({ to, className = '', children, ...rest }) {
  return (
    <a href={`#${to}`} className={className} {...rest}>
      {children}
    </a>
  );
}

export function ScreenFrame({ screen, children, compact = false }) {
  const index = marketingScreenIndex(screen.id);
  const prev = index > 0 ? MARKETING_SCREENS[index - 1] : null;
  const next = index >= 0 && index < MARKETING_SCREENS.length - 1 ? MARKETING_SCREENS[index + 1] : null;
  const total = String(TOTAL_MARKETING_SCREENS).padStart(2, '0');

  return (
    <div className={`screen-page${compact ? ' screen-page--compact' : ''}`} id={screen.elementId}>
      <div className="wrap">
        {children}
        <nav className="screen-pager" aria-label="Screen navigation">
          {prev ? (
            <RouteLink to={prev.path} className="screen-pager__link" rel="prev">
              <span className="screen-pager__label">Previous</span>
              <span className="screen-pager__name">{prev.name}</span>
            </RouteLink>
          ) : (
            <span />
          )}
          <span className="screen-pager__count">{screen.num} / {total}</span>
          {next ? (
            <RouteLink to={next.path} className="screen-pager__link screen-pager__link--next" rel="next">
              <span className="screen-pager__label">Next</span>
              <span className="screen-pager__name">{next.name}</span>
            </RouteLink>
          ) : (
            <RouteLink to="/" className="screen-pager__link screen-pager__link--next">
              <span className="screen-pager__label">Return</span>
              <span className="screen-pager__name">Overview</span>
            </RouteLink>
          )}
        </nav>
      </div>
    </div>
  );
}
