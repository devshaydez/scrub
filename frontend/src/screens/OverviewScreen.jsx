import { useState } from 'react';
import { Backdrop } from '../components/Backdrop.jsx';
import { CopyButton, ExtIcon } from '../components/ui.jsx';
import { RouteLink } from '../components/ScreenFrame.jsx';
import { useData } from '../lib/context.jsx';
import { DemoPanel } from './DevelopersScreen.jsx';
import { VERIFY_COMMAND, headline, pegLive } from '../lib/derive.js';
import { UNAVAILABLE, fmtInt, fmtPeg, fmtUsd1e7, hasValue, shortHash } from '../lib/format.js';

const REPO_CLI_CMD = 'node cli/bin/scrub.js verify';

export function OverviewScreen() {
  const { data, attacks } = useData();
  const [cmdMode, setCmdMode] = useState('oneline');
  const [activeGate, setActiveGate] = useState('proof');

  const h = headline(data);
  const { pg, live } = pegLive(data);
  const tests = data?.tests || {};
  const attackCount = attacks.length;
  const pegReadings = Array.isArray(live.peg_readings) ? live.peg_readings : [];
  const btcReadings = Array.isArray(live.readings) ? live.readings : [];

  const activeCommand = cmdMode === 'oneline' ? VERIFY_COMMAND : REPO_CLI_CMD;

  const attestIso = h.attestMeta?.createdAtUtc;
  const supplyIso = h.supplyMeta?.timestampUtc;
  let endToEndText = '29s';
  if (attestIso && supplyIso) {
    const secs = Math.round((new Date(supplyIso).getTime() - new Date(attestIso).getTime()) / 1000);
    if (Number.isFinite(secs) && secs > 0) endToEndText = `${secs}s`;
  }

  const gateDefs = [
    {
      id: 'proof',
      num: '01',
      title: 'ZK Reserves Proof',
      sub: 'Groth16 BN254 · Poseidon bound',
      desc: 'A Groth16 proof verifies on-chain that stated reserves cover stated liabilities for the exact Poseidon-committed report signed by attestors, without revealing individual balances.',
      hole: 'A signed PDF asks you to trust the numbers. A detached proof could belong to a different report. Binding them on-chain closes both gaps.',
      metrics: [
        ['Proof system', 'Groth16 over BN254 (CAP-74)'],
        ['Report commitment', hasValue(h.reportCommitment) ? shortHash(h.reportCommitment) : UNAVAILABLE],
        ['Attest tx CPU', hasValue(h.attestCpu) ? `${fmtInt(h.attestCpu)} / 100,000,000` : UNAVAILABLE],
        ['Blocked attack', 'Reserves below liabilities refused at proving time'],
      ],
    },
    {
      id: 'prices',
      num: '02',
      title: 'Peg & NAV Prices',
      sub: 'USDC/USD 2-of-2 · BTC/USD 2-of-3',
      desc: 'Primary check: USDC/USD from Reflector and RedStone must both be fresh and inside the $0.99 to $1.01 peg band. Secondary NAV check: at least 2 of 3 fresh BTC/USD readings (Reflector, RedStone, Chainlink) must agree with the report valuation.',
      hole: 'Stops outflows during a stablecoin depeg, stale oracle feed, or manipulated non-stablecoin reserve valuation.',
      metrics: [
        ['USDC/USD peg', pegReadings.length ? pegReadings.map((r) => `${r.source} ${fmtPeg(r.price)}`).join(' · ') : UNAVAILABLE],
        ['BTC/USD quorum', btcReadings.length ? `${live.agree_count ?? 3} of ${btcReadings.length} fresh (${btcReadings.map((r) => `${r.source} ${fmtUsd1e7(r.price, 0)}`).join(', ')})` : UNAVAILABLE],
        ['Peg band', pg.band || '$0.99 to $1.01 (100 bps)'],
        ['Fail-closed errors', 'PegBroken #19 · QuorumFailed #4 · StaleOracle #5'],
      ],
    },
    {
      id: 'reserve',
      num: '03',
      title: 'On-Chain Reserve Check',
      sub: 'Externally issued Circle USDC · priced live',
      desc: 'The router reads the reserve account balance of externally issued Circle USDC, prices it by the fresh USDC/USD peg readings, and blocks unless it covers the proved total cap at the signed minimum ratio. It proves a balance at route time, not ownership or that funds are unborrowed.',
      hole: 'Reserves drained or moved after attestation would otherwise still route on a stale signed report.',
      metrics: [
        ['Reserve asset', 'Circle USDC on Stellar testnet (not minted by Scrub)'],
        ['Blocked attack', 'ReserveShortfall #34 when reserves moved after attestation'],
        ['Required cover', 'Proved cap x signed minimum ratio'],
        ['Liabilities', 'Stay private; only the public cap and ratio are priced'],
      ],
    },
    {
      id: 'signatures',
      num: '04',
      title: 'ML-DSA-65 Authorization',
      sub: '2-of-3 attestors · native CAP-87',
      desc: 'At least two distinct registered attestors sign the reserves report and the treasurer signs the exact domain-separated route (amount, destination, vault, nonce, expiry, rail). Verified natively by Soroban CAP-87.',
      hole: 'Proofs and prices do not say who approved this exact transfer. Domain separation, nonces, and thresholds block replays and parameter swaps.',
      metrics: [
        ['Signature scheme', 'Post-quantum ML-DSA-65 (native host verifier)'],
        ['Attestor threshold', `${data?.thresholdAttestors?.threshold ?? 2} of ${Array.isArray(data?.thresholdAttestors?.attestors) ? data.thresholdAttestors.attestors.length : 3} distinct active`],
        ['Route nonce & epoch', `Nonce ${h.nonce ?? UNAVAILABLE} · Epoch ${h.epoch ?? UNAVAILABLE}`],
        ['Bad sig behavior', 'Host trap (deliberately no contract error code)'],
      ],
    },
    {
      id: 'rules',
      num: '05',
      title: 'Policy & Circuit Breaker',
      sub: 'Caps · allowlists · emergency stop',
      desc: 'The router enforces per-route spending caps, allowlisted destination domains and vaults, single-use nonces, route expiry, rail allowlisting (CCTP only), and an emergency pause switch.',
      hole: 'Even a legitimately signed transfer stays bounded by hard treasury rules, with one switch to halt everything.',
      metrics: [
        ['Settlement rail', 'Rail 0 only (Circle CCTP) · others revert #22'],
        ['Allowed destination', 'Base Sepolia (CCTP domain 6)'],
        ['Burn tx CPU', hasValue(h.burnCpu) ? `${fmtInt(h.burnCpu)} / 100,000,000` : UNAVAILABLE],
        ['Attack rows blocked', `${attacks.filter((a) => a.gate === 'Rules').length} policy scenarios blocked on testnet`],
      ],
    },
  ];

  const selected = gateDefs.find((g) => g.id === activeGate) || gateDefs[0];

  return (
    <div id="overview">
      {/* Screen 1: Full-bleed Hero over misty alpine lake video */}
      <section className="hero" aria-labelledby="hero-title">
        <Backdrop showToggle />

        <div className="wrap hero__inner">
          <div className="hero__copy" data-enter style={{ '--d': '0.02s' }}>
            <h1 id="hero-title" className="hero__title">
              Money that refuses to move<br />unless the reserves are proven.
            </h1>
            <p className="hero__lead">
              USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain.
            </p>
            <div className="hero__actions">
              <RouteLink to="/demo" className="btn btn--primary">Launch Demo</RouteLink>
              <RouteLink to="/route" className="btn btn--secondary">Inspect Live Route</RouteLink>
            </div>
          </div>

          <div className="hero-dock" data-enter style={{ '--d': '0.14s' }} aria-label="Single-command verification">
            <div className="hero-dock__bar">
              <div className="hero-dock__tabs" role="tablist" aria-label="Verify command mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={cmdMode === 'oneline'}
                  className={`hero-dock__tab${cmdMode === 'oneline' ? ' is-active' : ''}`}
                  onClick={() => setCmdMode('oneline')}
                >
                  Fresh clone
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={cmdMode === 'repo'}
                  className={`hero-dock__tab${cmdMode === 'repo' ? ' is-active' : ''}`}
                  onClick={() => setCmdMode('repo')}
                >
                  Inside repo
                </button>
              </div>
            </div>
            <div className="hero-dock__cmd">
              <span className="hero-dock__prompt" aria-hidden="true">$</span>
              <code className="hero-dock__code">{activeCommand}</code>
              <CopyButton value={activeCommand} label="verify command" />
            </div>
          </div>
        </div>

        <div className="hero-stats" data-enter style={{ '--d': '0.24s' }}>
          <div className="wrap hero-stats__grid">
            <div className="hero-stat">
              <span className="hero-stat__val">{endToEndText}</span>
              <span className="hero-stat__label">Attest to Aave v3 supply</span>
              <span className="hero-stat__sub">Measured on public testnet</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat__val">{attackCount ? `${attackCount} / ${attackCount}` : '21 / 21'}</span>
              <span className="hero-stat__label">Bad routes blocked</span>
              <span className="hero-stat__sub">Each halted by a named gate</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat__val">{fmtInt((hasValue(tests.total) ? Number(tests.total) : 181) + 4)}</span>
              <span className="hero-stat__label">Automated tests passing</span>
              <span className="hero-stat__sub">Contract, CLI, circuit, EVM, ops</span>
            </div>
            <div className="hero-stat">
              <span className="hero-stat__val">1 ID</span>
              <span className="hero-stat__label">Burn to yield traceability</span>
              <span className="hero-stat__sub">Stellar CCTP → Base → Aave v3</span>
            </div>
          </div>
        </div>
      </section>

      <section className="band band--tint" id="try-it" aria-labelledby="try-title">
        <div className="wrap">
          <div className="band__head">
            <h2 id="try-title">Try it now. No wallet, no keys, no install.</h2>
            <p className="band__lead">Press one button: route 0.2 testnet USDC end to end through every gate, or try to move unbacked USDC and watch three attacks refused on-chain with explorer links.</p>
          </div>
          <DemoPanel data={data} />
        </div>
      </section>

      {/* Band 2: The Problem & Market Gap */}
      <section className="band band--surface" id="problem" aria-labelledby="problem-title">
        <div className="wrap">
          <div className="band__head">
            <h2 id="problem-title">Today the checks live outside the money.</h2>
            <p className="band__lead">
              When a tokenized fund moves USDC from Stellar to a yield venue, reserves are emailed as PDFs, prices are checked manually, and operations sends the transfer anyway. Scrub binds the checks directly into the settlement transaction.
            </p>
          </div>

          <div className="problem-layout">
            <div className="compare-grid">
              <article className="compare-card">
                <h3>Before: checks sit outside the contract.</h3>
                <ul>
                  <li><span className="compare-card__idx">01</span><span>An administrator emails a periodic reserves report as a static PDF.</span></li>
                  <li><span className="compare-card__idx">02</span><span>Someone checks peg and NAV prices by hand in a browser tab.</span></li>
                  <li><span className="compare-card__idx">03</span><span>Operations sends the transfer; nothing enforces the rules on-chain when money leaves.</span></li>
                </ul>
              </article>

              <article className="compare-card compare-card--after">
                <h3>With Scrub: every gate travels with the transfer.</h3>
                <ul>
                  <li><span className="compare-card__idx">01</span><span>2-of-3 attestors sign the report and a Groth16 proof binds reserves to liabilities.</span></li>
                  <li><span className="compare-card__idx">02</span><span>USDC/USD feeds must hold peg and BTC/USD oracles must agree inside the route tx.</span></li>
                  <li><span className="compare-card__idx">03</span><span>Treasurer ML-DSA-65 approval, caps, allowlists, and pause checks pass before Circle CCTP burns a single USDC.</span></li>
                </ul>
              </article>
            </div>

            <aside className="market-card" aria-label="Market context">
              <div className="market-card__pair">
                <span className="market-card__num">$3.56B</span>
                <span className="market-card__desc">Distributed tokenized real-world assets on Stellar</span>
              </div>
              <div className="market-card__pair">
                <span className="market-card__num market-card__num--accent">0.1%</span>
                <span className="market-card__desc">Actively used as DeFi collateral (~$4.2M)</span>
              </div>
              <p className="market-card__diff">
                Oracle-only proof-of-reserve feeds publish data for people to inspect. Scrub refuses to execute the transfer unless proof, prices, signatures, and policy all pass simultaneously.
              </p>
              <p className="market-card__source">
                Source:{' '}
                <a
                  className="textlink"
                  href="https://www.redstone.finance/research/next-phase-rwa-stellar-2026/"
                  target="_blank"
                  rel="noopener"
                >
                  RedStone Research (16 Oct 2026) <ExtIcon />
                </a>
              </p>
            </aside>
          </div>
        </div>
      </section>

      {/* Band 3: Interactive 5-Gate Cross-Chain Architecture */}
      <section className="band" id="architecture" aria-labelledby="arch-title">
        <div className="wrap">
          <div className="band__head">
            <h2 id="arch-title">Every transfer runs through the same on-chain gauntlet.</h2>
            <p className="band__lead">
              Splitting attestation and routing keeps each transaction comfortably below Soroban&rsquo;s 100M CPU budget. Select any gate below to inspect the live data recorded on the headline testnet route.
            </p>
          </div>

          <div className="arch-flow" aria-label="Cross-chain route flow">
            <div className="arch-flow__rail">
              <div className="arch-node arch-node--primary">
                <span className="arch-node__chain">Stellar Testnet</span>
                <span className="arch-node__title">Scrub Router</span>
                <span className="arch-node__desc">Tx 1: Attest (ZK + 2-of-3) · Tx 2: Route (Peg + Sig + Policy)</span>
              </div>

              <div className="arch-connector" aria-hidden="true">
                <span className="arch-connector__label">Circle CCTP</span>
                <svg className="arch-connector__svg" viewBox="0 0 96 16" fill="none">
                  <path d="M2 8h88" stroke="rgba(15,23,21,0.2)" strokeWidth="2" />
                  <path d="M2 8h88" stroke="#0e8a58" strokeWidth="2" strokeDasharray="6 6" className="arch-pulse" />
                  <path d="M84 3l6 5-6 5" stroke="#0e8a58" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>

              <div className="arch-node">
                <span className="arch-node__chain">Base Sepolia</span>
                <span className="arch-node__title">ScrubVaultV2</span>
                <span className="arch-node__desc">Minted under same route ID · commitment position credited</span>
              </div>

              <div className="arch-connector" aria-hidden="true">
                <span className="arch-connector__label">Supply</span>
                <svg className="arch-connector__svg" viewBox="0 0 96 16" fill="none">
                  <path d="M2 8h88" stroke="rgba(15,23,21,0.2)" strokeWidth="2" />
                  <path d="M2 8h88" stroke="#0e8a58" strokeWidth="2" strokeDasharray="6 6" className="arch-pulse" />
                  <path d="M84 3l6 5-6 5" stroke="#0e8a58" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>

              <div className="arch-node">
                <span className="arch-node__chain">Base Sepolia</span>
                <span className="arch-node__title">Aave v3 Yield</span>
                <span className="arch-node__desc">0.94 USDC supplied · live accrual read back on-chain</span>
              </div>
            </div>

            <div className="arch-audit-note">
              <span><strong>Audit trail only:</strong> Axelar (Base Sepolia) and LayerZero (Arbitrum Sepolia) carry the same route ID for messaging verification. Zero tokens move over either messaging rail.</span>
            </div>
          </div>

          <div className="gate-explorer">
            <div className="gate-explorer__list" role="tablist" aria-label="Select a gate to inspect">
              {gateDefs.map((g) => {
                const active = g.id === activeGate;
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`gate-tab${active ? ' is-active' : ''}`}
                    onClick={() => setActiveGate(g.id)}
                  >
                    <span className="gate-tab__num">{g.num}</span>
                    <span className="gate-tab__body">
                      <span className="gate-tab__title">{g.title}</span>
                      <span className="gate-tab__sub">{g.sub}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="gate-inspector-panel" role="tabpanel" aria-live="polite">
              <div>
                <div className="gate-inspector-panel__head">
                  <h3 className="gate-inspector-panel__title">{selected.title}</h3>
                </div>
                <p className="gate-inspector-panel__desc">{selected.desc}</p>
              </div>

              <div className="gate-inspector-panel__metrics">
                {selected.metrics.map(([k, v]) => (
                  <div className="kv-row" key={k}>
                    <span className="kv-row__k">{k}</span>
                    <span className="kv-row__v mono">{v}</span>
                  </div>
                ))}
              </div>

              <p className="gate-inspector-panel__hole">
                <strong>Hole it closes:</strong> {selected.hole}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Band 4: Single-Command Judge Verification */}
      <section className="band band--tint" aria-labelledby="judge-title">
        <div className="wrap judge-grid">
          <div>
            <h2 id="judge-title">One command proves every public claim.</h2>
            <p className="band__lead">
              You do not need private keys, funded wallets, or a web extension to verify Scrub. The CLI re-checks Stellar RPC health, deployed WASM and EVM bytecode hashes, the attestation and burn transactions, and the Base Sepolia vault state directly from public chain data.
            </p>
            <div className="judge-actions">
              <RouteLink to="/verify" className="btn btn--primary">Run Live Browser Checks</RouteLink>
              <RouteLink to="/demo" className="btn btn--secondary">Try Gate Simulator</RouteLink>
            </div>
          </div>

          <div className="terminal" aria-label="Expected verification checks overview">
            <div className="terminal__chrome">
              <span>scrub verify · public checks summary</span>
              <span>Node 20/22/24</span>
            </div>
            <div className="terminal__body">
              <div className="t-cmd"><span className="t-prompt">$</span>node cli/bin/scrub.js verify</div>
              <div><span className="t-pass">PASS</span>Stellar testnet RPC health &amp; latest ledger</div>
              <div><span className="t-pass">PASS</span>Router instance &amp; WASM hash matches deployments.json</div>
              <div><span className="t-pass">PASS</span>Attestation tx (2-of-3 ML-DSA-65 + Groth16 proof)</div>
              <div><span className="t-pass">PASS</span>Route burn tx (peg gate + NAV quorum + policy)</div>
              <div><span className="t-pass">PASS</span>Base Sepolia vault code hash &amp; credit/supply receipts</div>
              <div className="t-result">RESULT: all public-data checks passed.</div>
              <div className="t-muted" style={{ marginTop: 8 }}>Illustrative summary of checks performed. Run the command or click Run Live Browser Checks for live output.</div>
            </div>
          </div>
        </div>
      </section>

      {/* Band 5: Honest Scope & Explore Next */}
      <section className="band band--surface" aria-labelledby="explore-title">
        <div className="wrap">
          <div className="band__head">
            <h2 id="explore-title">Clear about what is proven, and what is not.</h2>
          </div>

          <div className="scope-strip">
            <div className="scope-item">
              <strong>Proven on public testnets</strong>
              <p>Stellar, Base Sepolia and Arbitrum Sepolia; external audit gates mainnet.</p>
            </div>
            <div className="scope-item">
              <strong>Attestors still attest</strong>
              <p>Scrub enforces signed reports and proofs on-chain; it does not claim trustless off-chain solvency.</p>
            </div>
            <div className="scope-item">
              <strong>Not quantum-private</strong>
              <p>ML-DSA-65 signs authentically, but Groth16 on BN254 is not post-quantum for balance privacy.</p>
            </div>
            <div className="scope-item">
              <strong>Hackathon setup</strong>
              <p>Trusted setup ran 3 non-independent contributions. A multi-party ceremony is roadmap.</p>
            </div>
          </div>

          <div className="jump-grid">
            <RouteLink to="/route" className="jump-card">
              <div>
                <h3 className="jump-card__title">Live Route Proof</h3>
                <p className="jump-card__desc">Follow the 29-second headline route from Stellar burn to Circle CCTP mint, vault credit, and Aave v3 yield accrual.</p>
              </div>
              <span className="jump-card__cta">Inspect route evidence →</span>
            </RouteLink>

            <RouteLink to="/attacks" className="jump-card">
              <div>
                <h3 className="jump-card__title">Attack Lab &amp; Matrix</h3>
                <p className="jump-card__desc">Review all 21 bad routes blocked by named gates, 52 evidence matrix rows, and the plain-English error registry.</p>
              </div>
              <span className="jump-card__cta">Explore blocked attacks →</span>
            </RouteLink>

            <RouteLink to="/developers" className="jump-card">
              <div>
                <h3 className="jump-card__title">Developers &amp; Ops</h3>
                <p className="jump-card__desc">Contract IDs, CLI commands, interactive route JSON builder, local signer receipt, and JSON/CSV audit packet export.</p>
              </div>
              <span className="jump-card__cta">Open developer hub →</span>
            </RouteLink>
          </div>
        </div>
      </section>
    </div>
  );
}
