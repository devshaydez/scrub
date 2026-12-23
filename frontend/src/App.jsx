import { useCallback, useEffect, useState } from 'react';
import { Footer } from './components/Footer.jsx';
import { Nav } from './components/Nav.jsx';
import { useUi } from './lib/context.jsx';
import { resolveHash, screenById } from './screens.js';
import { OverviewScreen } from './screens/OverviewScreen.jsx';
import { DemoScreen } from './screens/DemoScreen.jsx';
import { RouteScreen } from './screens/RouteScreen.jsx';
import { AttackScreen } from './screens/AttackScreen.jsx';
import { DevelopersScreen } from './screens/DevelopersScreen.jsx';
import { LimitsScreen } from './screens/LimitsScreen.jsx';

const SCREEN_COMPONENTS = {
  overview: OverviewScreen,
  demo: DemoScreen,
  route: RouteScreen,
  attacks: AttackScreen,
  developers: DevelopersScreen,
  limits: LimitsScreen,
};

function setMeta(attr, key, content) {
  const el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (el) el.setAttribute('content', content);
}

function updateDocumentMeta(screen) {
  document.title = screen.title;
  setMeta('name', 'description', screen.description);
  setMeta('property', 'og:title', screen.title);
  setMeta('property', 'og:description', screen.description);
  setMeta('property', 'og:url', 'https://devshaydez.github.io/scrub/dashboard/');
  setMeta('name', 'twitter:title', screen.title);
  setMeta('name', 'twitter:description', screen.description);
}

function Toast() {
  const { toast } = useUi();
  return (
    <div className={`toast${toast.visible ? ' is-visible' : ''}`} role="status" aria-live="polite">
      {toast.message}
    </div>
  );
}

export function App() {
  const [route, setRoute] = useState(() => resolveHash(window.location.hash));
  const [sheetOpen, setSheetOpen] = useState(false);
  const screen = screenById(route.screenId);
  const Screen = SCREEN_COMPONENTS[screen.id] || OverviewScreen;
  const isStandalone = Boolean(screen.standalone);

  useEffect(() => {
    const onHash = () => setRoute(resolveHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    setSheetOpen(false);
  }, [route.screenId, route.subTab, route.anchor]);

  useEffect(() => {
    const isOverview = screen.id === 'overview';
    document.body.classList.toggle('is-overview', isOverview);
    document.body.classList.toggle('is-inner', !isOverview && !isStandalone);
    document.body.classList.toggle('is-app', isStandalone);
    updateDocumentMeta(screen);

    if (route.anchor) {
      let tries = 0;
      let timer = 0;
      const scrollToAnchor = () => {
        const target = document.getElementById(route.anchor);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (tries < 12) {
          tries += 1;
          timer = window.setTimeout(scrollToAnchor, 120);
        }
      };
      timer = window.setTimeout(scrollToAnchor, 60);
      return () => window.clearTimeout(timer);
    }

    window.scrollTo(0, 0);
    return undefined;
  }, [screen, route.anchor, isStandalone]);

  useEffect(() => {
    const onScroll = () => {
      document.body.classList.toggle('is-scrolled', window.scrollY > 36);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navigate = useCallback((hashPath) => {
    const next = resolveHash(hashPath);
    if (window.location.hash === `#${hashPath}`) {
      setRoute({ ...next });
    } else {
      window.location.hash = `#${hashPath}`;
    }
    setSheetOpen(false);
  }, []);

  if (isStandalone) {
    return (
      <div className="app-shell-demo">
        <main id="main" tabIndex={-1}>
          <div className="screen-enter" key={screen.id}>
            <Screen screen={screen} route={route} navigate={navigate} />
          </div>
        </main>
        <Toast />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Nav screen={screen} sheetOpen={sheetOpen} setSheetOpen={setSheetOpen} />
      <main id="main" tabIndex={-1}>
        <div className="screen-enter" key={screen.id}>
          <Screen screen={screen} route={route} navigate={navigate} />
        </div>
      </main>
      <Footer />
      <Toast />
    </div>
  );
}
