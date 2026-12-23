import { useCallback, useEffect, useState } from 'react';
import { Backdrop } from './components/Backdrop.jsx';
import { Nav } from './components/Nav.jsx';
import { useUi } from './lib/context.jsx';
import { SCREENS, screenById } from './screens.js';
import { CoverScreen } from './screens/CoverScreen.jsx';
import { ProblemScreen } from './screens/ProblemScreen.jsx';
import { HowScreen } from './screens/HowScreen.jsx';
import { GatesScreen } from './screens/GatesScreen.jsx';
import { RouteScreen } from './screens/RouteScreen.jsx';
import { VaultScreen } from './screens/VaultScreen.jsx';
import { AttackScreen } from './screens/AttackScreen.jsx';
import { ContractsScreen } from './screens/ContractsScreen.jsx';
import { EvidenceScreen } from './screens/EvidenceScreen.jsx';
import { BuildScreen } from './screens/BuildScreen.jsx';
import { ErrorsScreen } from './screens/ErrorsScreen.jsx';
import { VerifyScreen } from './screens/VerifyScreen.jsx';
import { OpsScreen } from './screens/OpsScreen.jsx';
import { LimitsScreen } from './screens/LimitsScreen.jsx';
import { FaqScreen } from './screens/FaqScreen.jsx';
import { ConsoleScreen } from './screens/ConsoleScreen.jsx';

const SCREEN_COMPONENTS = {
  cover: CoverScreen,
  problem: ProblemScreen,
  how: HowScreen,
  gates: GatesScreen,
  route: RouteScreen,
  vault: VaultScreen,
  attacks: AttackScreen,
  contracts: ContractsScreen,
  evidence: EvidenceScreen,
  build: BuildScreen,
  errors: ErrorsScreen,
  verify: VerifyScreen,
  ops: OpsScreen,
  limits: LimitsScreen,
  faq: FaqScreen,
  console: ConsoleScreen,
};

function idFromHash() {
  const raw = String(window.location.hash || '').replace(/^#/, '');
  const bare = raw.startsWith('/') ? raw.slice(1) : raw;
  if (!bare) return 'cover';
  const clean = bare.split(/[?&]/)[0];
  const byPath = SCREENS.find((s) => s.path === '/' + clean || s.id === clean);
  if (byPath) return byPath.id;
  const byElement = SCREENS.find((s) => s.elementId === clean);
  return byElement ? byElement.id : 'cover';
}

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
  const [screenId, setScreenId] = useState(idFromHash);
  const [sheetOpen, setSheetOpen] = useState(false);
  const screen = screenById(screenId);
  const Screen = SCREEN_COMPONENTS[screen.id] || CoverScreen;

  useEffect(() => {
    const onHash = () => setScreenId(idFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    setSheetOpen(false);
  }, [screenId]);

  useEffect(() => {
    const isCover = screen.id === 'cover';
    document.body.classList.toggle('inner-page', !isCover);
    document.body.classList.toggle('past-cover', !isCover);
    updateDocumentMeta(screen);
    window.scrollTo(0, 0);

    if (isCover) {
      const onScroll = () => document.body.classList.toggle('past-cover', window.scrollY >= 24);
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
      return () => window.removeEventListener('scroll', onScroll);
    }
    return undefined;
  }, [screen]);

  const openIndex = useCallback(() => setSheetOpen(true), []);

  return (
    <>
      <Nav screen={screen} sheetOpen={sheetOpen} setSheetOpen={setSheetOpen} />
      {screen.id !== 'cover' ? <Backdrop fixed /> : null}
      <main id="main" tabIndex={-1} key={screen.id} className="screen-enter">
        <Screen screen={screen} onOpenIndex={openIndex} />
      </main>
      <Toast />
    </>
  );
}
