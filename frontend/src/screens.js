export const MARKETING_SCREENS = [
  {
    id: 'overview',
    elementId: 'overview',
    path: '/',
    num: '01',
    name: 'Overview',
    navLabel: 'Overview',
    title: 'Scrub: Money that refuses to move unless the reserves are proven',
    description: 'Scrub checks reserves, prices and signatures on-chain before any USDC leaves the treasury. If a check fails, nothing moves. A read-only record of a testnet build.',
  },
  {
    id: 'route',
    elementId: 'route',
    path: '/route',
    num: '02',
    name: 'Live Route',
    navLabel: 'Live Route',
    title: 'Live Route | Scrub',
    description: 'One recorded testnet transfer step by step, from Stellar burn through Circle CCTP into a Base Sepolia vault earning Aave v3 yield.',
  },
  {
    id: 'attacks',
    elementId: 'attack-lab',
    path: '/attacks',
    num: '03',
    name: 'Attack Lab',
    navLabel: 'Attack Lab',
    title: 'Attack Lab | Scrub',
    description: 'Bad transfers attempted against the deployed testnet contracts, the full evidence matrix, and the plain-English error registry.',
  },
  {
    id: 'developers',
    elementId: 'developers',
    path: '/developers',
    num: '04',
    name: 'Developers',
    navLabel: 'Developers',
    title: 'Developers | Scrub',
    description: 'Deployed contract addresses, CLI and operator scripts, route request JSON builder, signer console, guardrails check, and audit packet downloads.',
  },
  {
    id: 'limits',
    elementId: 'limits',
    path: '/limits',
    num: '05',
    name: 'Honest Limits',
    navLabel: 'Limits',
    title: 'Honest Limits | Scrub',
    description: 'What is proven on public testnets, what is not claimed, treasurer FAQ, and how to run a testnet pilot.',
  },
];

export const DEMO_SCREEN = {
  id: 'demo',
  elementId: 'demo',
  path: '/demo',
  standalone: true,
  name: 'Workbench',
  title: 'Workbench | Scrub',
  description: 'Standalone interactive gate simulator and live read-only public RPC verifier for Stellar testnet and Base Sepolia.',
};

export const SCREENS = [...MARKETING_SCREENS, DEMO_SCREEN];
export const TOTAL_MARKETING_SCREENS = MARKETING_SCREENS.length;

// Maps primary and legacy hash routes to { screenId, subTab, anchor }.
export const ROUTE_ALIASES = {
  '': { screenId: 'overview' },
  overview: { screenId: 'overview' },
  problem: { screenId: 'overview', anchor: 'problem' },
  how: { screenId: 'overview', anchor: 'architecture' },
  demo: { screenId: 'demo', subTab: 'simulator' },
  console: { screenId: 'demo', subTab: 'simulator' },
  verify: { screenId: 'demo', subTab: 'verify' },
  route: { screenId: 'route' },
  gates: { screenId: 'route', anchor: 'gates' },
  vault: { screenId: 'route', anchor: 'vault' },
  attacks: { screenId: 'attacks', subTab: 'attacks' },
  'attack-lab': { screenId: 'attacks', subTab: 'attacks' },
  evidence: { screenId: 'attacks', subTab: 'evidence' },
  errors: { screenId: 'attacks', subTab: 'errors' },
  'error-registry': { screenId: 'attacks', subTab: 'errors' },
  developers: { screenId: 'developers', subTab: 'contracts' },
  contracts: { screenId: 'developers', subTab: 'contracts' },
  build: { screenId: 'developers', subTab: 'cli' },
  ops: { screenId: 'developers', subTab: 'ops' },
  limits: { screenId: 'limits' },
  faq: { screenId: 'limits', anchor: 'faq' },
};

export function resolveHash(rawHash = '') {
  const raw = String(rawHash || '').replace(/^#/, '');
  const bare = raw.startsWith('/') ? raw.slice(1) : raw;
  const clean = bare.split(/[?&]/)[0].replace(/\/+$/, '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ROUTE_ALIASES, clean)) {
    return ROUTE_ALIASES[clean];
  }
  return { screenId: 'overview' };
}

export function marketingScreenIndex(id) {
  return MARKETING_SCREENS.findIndex((s) => s.id === id);
}

export function screenById(id) {
  return SCREENS.find((s) => s.id === id) || MARKETING_SCREENS[0];
}
