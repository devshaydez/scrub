import { useMemo, useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { AddrLine, Badge, CmdLine, CopyButton, ErrorState, Loading, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline, routeRequestJson } from '../lib/derive.js';
import { UNAVAILABLE, hasValue } from '../lib/format.js';

const BUILD_TABS = [
  ['scripts', 'Operator scripts'],
  ['cli', 'CLI'],
  ['contracts', 'Contracts'],
  ['request', 'Route request'],
];

function ContractGroup({ name, chain, addr, note, entries }) {
  return (
    <article className="build__contract">
      <div className="build__contract-head">
        <h3>{name}</h3>
        <Badge kind="neutral">{chain === 'base' ? 'Base Sepolia' : 'Stellar testnet'}</Badge>
      </div>
      <p className="build__note">{note}</p>
      <p className="build__addr"><AddrLine addr={addr} chain={chain} label={name + ' address'} /></p>
      <Tech summary={`${entries.length} entry points`}>
        <ul className="entry-list">
          {entries.map(([sig, desc]) => (
            <li key={sig}><code className="mono">{sig}</code><span>{desc}</span></li>
          ))}
        </ul>
      </Tech>
    </article>
  );
}

function BuildView({ data }) {
  const c = data.contracts || {};
  const y = data.yield || {};
  const h = headline(data);
  const vault = h.vault || data.evmVaultV2 || y.vaultV2;
  const [tab, setTab] = useState('scripts');
  const [form, setForm] = useState(() => ({
    amount: String(h.amountBurnedUsdc ?? 1),
    dest: '6',
    vault: vault || '',
    nonce: String(h.nonce ?? 0),
    expiry: '30',
    rail: '0',
  }));

  const preview = useMemo(() => routeRequestJson(form), [form]);
  const previewJson = useMemo(() => JSON.stringify(preview, null, 2), [preview]);
  const issues = useMemo(() => {
    const out = [];
    if (!(Number(form.amount) > 0)) out.push('Amount must be greater than zero. The router returns PolicyLimit #8.');
    else if (preview.amount % 10 !== 0) out.push('Amount has a sub-1e-6 remainder. The router returns InvalidAmount #12.');
    if (form.vault === '0x000000000000000000000000000000000000dEaD') out.push('The example vault is not allowlisted. The router returns VaultNotAllowed #14.');
    if (Number(form.rail) !== 0) out.push('Only Circle CCTP (rail 0) settles USDC. Other rails revert RailNotAllowed #22.');
    return out;
  }, [form, preview]);

  const setField = (name) => (e) => setForm((prev) => ({ ...prev, [name]: e.target.value }));

  const onTabKey = (e, key) => {
    const idx = BUILD_TABS.findIndex(([k]) => k === key);
    let next = null;
    if (e.key === 'ArrowRight') next = BUILD_TABS[(idx + 1) % BUILD_TABS.length][0];
    else if (e.key === 'ArrowLeft') next = BUILD_TABS[(idx - 1 + BUILD_TABS.length) % BUILD_TABS.length][0];
    else if (e.key === 'Home') next = BUILD_TABS[0][0];
    else if (e.key === 'End') next = BUILD_TABS[BUILD_TABS.length - 1][0];
    if (next) {
      e.preventDefault();
      setTab(next);
      const el = document.getElementById(`build-tab-${next}`);
      if (el) el.focus();
    }
  };

  return (
    <div className="build">
      <div className="build__tabs" role="tablist" aria-label="Integration path">
        {BUILD_TABS.map(([key, label]) => {
          const on = tab === key;
          return (
            <button
              key={key}
              className={`build__tab${on ? ' is-active' : ''}`}
              type="button"
              role="tab"
              id={`build-tab-${key}`}
              aria-controls={`build-panel-${key}`}
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => setTab(key)}
              onKeyDown={(e) => onTabKey(e, key)}
            >
              {label}
            </button>
          );
        })}
      </div>

      <section className="build__panel" id="build-panel-scripts" role="tabpanel" aria-labelledby="build-tab-scripts" tabIndex="0" hidden={tab !== 'scripts'}>
        <p className="build__intro">The proven submission path is the repository scripts. They need funded testnet keys and the deployment already recorded in <code>deployments.json</code>.</p>
        <div className="build__recipe">
          <div className="build__recipe-head"><h3>Demo path</h3><span className="tag-note">setup · quorum · attest · CCTP route</span></div>
          <CmdLine text="node scripts/demo.mjs" label="demo command" />
          <p className="build__note"><code>node scripts/demo.mjs</code> runs setup, quorum setup and attest, then stops. After the router is funded, the CCTP leg is <code>make demo</code> or <code>node scripts/demo.mjs route-cctp</code>. Non-CCTP rails revert <code>RailNotAllowed #22</code>.</p>
        </div>
        <div className="build__recipe">
          <div className="build__recipe-head"><h3>Fresh headline route</h3><span className="tag-note">writes new hashes as each step lands</span></div>
          <CmdLine text="node scripts/fresh-headline-route.mjs --preflight" label="preflight command" />
          <CmdLine text="node scripts/fresh-headline-route.mjs" label="fresh route command" />
          <p className="build__note">Preflight reads router USDC, pause state, used nonces, the live quorum and vault state without sending anything. The full run attests, burns, mints, credits and supplies, then records each hash in <code>deployments.json</code>.</p>
        </div>
      </section>

      <section className="build__panel" id="build-panel-cli" role="tabpanel" aria-labelledby="build-tab-cli" tabIndex="0" hidden={tab !== 'cli'}>
        <p className="build__intro">Install once with <code>cd cli &amp;&amp; npm ci</code>. These commands are read-only unless they say otherwise.</p>
        <div className="build__recipe">
          <div className="build__recipe-head"><h3>Verify the deployment</h3><span className="tag-note">public data only</span></div>
          <CmdLine text="node cli/bin/scrub.js verify" label="verify command" />
          <p className="build__note">Checks the router contract, the route transaction and the recorded CCTP legs against public RPCs. Exits non-zero on any failed or unverified leg.</p>
        </div>
        <div className="build__recipe">
          <div className="build__recipe-head"><h3>Inspect the evidence</h3><span className="tag-note">reads deployments.json</span></div>
          <CmdLine text="node cli/bin/scrub.js attack" label="attack command" />
          <CmdLine text="node cli/bin/scrub.js demo" label="demo command" />
          <p className="build__note">The demo runs five local steps. Without a deployment the on-chain steps print UNVERIFIED and exit non-zero; the local cryptography is real and labelled local.</p>
        </div>
        <div className="build__recipe">
          <div className="build__recipe-head"><h3>Test keys</h3><span className="tag-note">testnet only · gitignored</span></div>
          <CmdLine text="node cli/bin/scrub.js keygen --role attestor" label="attestor keygen command" />
          <CmdLine text="node cli/bin/scrub.js keygen --role treasurer" label="treasurer keygen command" />
          <p className="build__note">Keys are written to <code>cli/keys/&lt;role&gt;.json</code> with mode 0600. Never use them with real funds.</p>
        </div>
        <div className="build__warn">
          <strong>Legacy commands.</strong>
          <p><code>attest</code> and <code>route</code> sign locally only and refuse submission against the current threshold ABI. Use the operator scripts for submission.</p>
        </div>
      </section>

      <section className="build__panel" id="build-panel-contracts" role="tabpanel" aria-labelledby="build-tab-contracts" tabIndex="0" hidden={tab !== 'contracts'}>
        <p className="build__intro">Deployed entry points, grouped by contract. Addresses come from <code>deployments.json</code>; signatures from the source in this repository.</p>
        <div className="build__contracts">
          <ContractGroup
            name="Router"
            chain="stellar"
            addr={c.router}
            note="Holds the treasury USDC, runs the four gates, then burns through Circle CCTP."
            entries={[
              ['submit_attestation(signers, report, proof, public_signals)', 'Stores a signed reserves attestation after the proof and 2-of-3 signatures check out.'],
              ['route(attestation_id, req, treasurer_sig)', 'Runs the four gates, then burns USDC through Circle CCTP. Only rail 0 (CCTP) settles; other rails revert RailNotAllowed #22.'],
              ['pause() / unpause() / paused()', 'The emergency stop and its read.'],
              ['allow_destination(dest_domain, allowed)', 'Approves a CCTP destination domain.'],
              ['allow_vault(vault, allowed)', 'Approves a 32-byte EVM vault address.'],
              ['set_max_route_amount(amount)', 'Admin spending cap per route.'],
              ['set_cctp_max_fee(fee)', 'Admin cap on the Circle forwarding fee.'],
              ['rotate_treasurer(new_pk)', 'Replaces the treasurer signing key.'],
              ['get_attestation(id) / get_route(id) / nonce_used(nonce)', 'Read-only lookups.'],
            ]}
          />
          <ContractGroup
            name="Attestor registry"
            chain="stellar"
            addr={c.attestorRegistry}
            note="Admin-managed list of attestors and their signing keys."
            entries={[
              ['add_attestor(id, public_key, possession_proof)', 'Admin adds an attestor after a possession proof checks out.'],
              ['rotate_key(id, new_key)', 'Admin replaces an attestor key.'],
              ['deactivate(id)', 'Admin removes an attestor.'],
              ['is_active(id, key) / get_attestor(id)', 'Reads for the router and for people.'],
            ]}
          />
          <ContractGroup
            name="Quorum"
            chain="stellar"
            addr={c.quorum}
            note="Reads the price feeds, checks freshness and agreement, and checks the USDC/USD peg band."
            entries={[
              ['read_quorum(valuation_price)', 'Returns the price result and a status code the router maps to errors.'],
              ['set_limits(max_staleness, max_deviation_bps)', 'Bounded admin update for freshness and agreement; out-of-bounds values revert LimitOutOfBounds #23 and changes emit events.'],
              ['set_peg_limits(peg_band_bps, peg_max_staleness)', 'Bounded admin update for the USDC/USD band, with the same on-chain bounds and events.'],
              ['get_config()', 'Reads the current configuration.'],
            ]}
          />
          <ContractGroup
            name="Base vault"
            chain="base"
            addr={vault}
            note="Credits CCTP routes into positions, supplies idle USDC to Aave v3 and handles proven withdrawals."
            entries={[
              ['creditRoute(routeId, amount, commitment)', 'Credits one route into a position.'],
              ['supplyToAave(amount)', 'Owner supplies idle USDC to Aave v3.'],
              ['withdrawFromAave(amount)', 'Owner pulls liquidity back.'],
              ['withdrawWithProof(...)', 'A holder withdraws with a position proof and a one-time nullifier.'],
              ['depositPlain(amount) / redeemPlain(shares, recipient)', 'Test-vault deposit and redeem.'],
              ['totalAssets() / sharePrice() / convertToShares(assets) / convertToAssets(shares)', 'Read-only vault accounting.'],
            ]}
          />
        </div>
      </section>

      <section className="build__panel" id="build-panel-request" role="tabpanel" aria-labelledby="build-tab-request" tabIndex="0" hidden={tab !== 'request'}>
        <p className="build__intro">The treasurer signs this exact request: amount, destination, vault, nonce, expiry and rail. Change the fields to see the shape; nothing is signed or sent.</p>
        <div className="req">
          <div className="req__form">
            <label className="field"><span>Amount (USDC)</span><input type="number" inputMode="decimal" min="0" step="0.0000001" value={form.amount} onChange={setField('amount')} /></label>
            <label className="field">
              <span>Destination</span>
              <select value={form.dest} onChange={setField('dest')}>
                <option value="6">Base Sepolia · domain 6</option>
                <option value="27">Stellar · domain 27</option>
              </select>
            </label>
            <label className="field">
              <span>Vault</span>
              <select value={form.vault} onChange={setField('vault')}>
                <option value={vault || ''}>Recorded vault · allowlisted</option>
                <option value="0x000000000000000000000000000000000000dEaD">Example unlisted vault · 0x…dEaD</option>
              </select>
            </label>
            <label className="field"><span>Nonce</span><input type="number" min="0" step="1" value={form.nonce} onChange={setField('nonce')} /></label>
            <label className="field"><span>Expires in (minutes)</span><input type="number" min="1" step="1" value={form.expiry} onChange={setField('expiry')} /></label>
            <label className="field">
              <span>Rail</span>
              <select value={form.rail} onChange={setField('rail')}>
                <option value="0">Circle CCTP · settles USDC</option>
                <option value="1">Rail 1 · rejected (RailNotAllowed #22)</option>
                <option value="2">Rail 2 · rejected (RailNotAllowed #22)</option>
              </select>
            </label>
          </div>
          <div className="req__out">
            <div className="req__out-head">
              <span className="code-label">Request shape</span>
              <CopyButton value={previewJson} label="route request JSON" />
            </div>
            <pre className="codeblock"><code>{previewJson}</code></pre>
            <div className="req__warn">
              {issues.length
                ? issues.map((msg) => <p className="build__warn-line" key={msg}>{msg}</p>)
                : <p className="muted">Shape check only. Nothing is signed, submitted or connected to a wallet here.</p>}
            </div>
            <p className="build__note">Amount is in 7-decimal stroops (1 USDC = 10,000,000). The vault is a 32-byte EVM address. This is the JSON shape, not the exact XDR encoding the contract takes.</p>
          </div>
        </div>
      </section>
    </div>
  );
}

function BuildBody() {
  const { loading, errorDetail, retry, data } = useData();
  if (loading) return <p className="loading">Loading the integration path…</p>;
  if (errorDetail) return <ErrorState detail={errorDetail} onRetry={retry} />;
  return <BuildView data={data} />;
}

export function BuildScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Build and integrate</p>
        <h1 id="build-title">A working testnet path, without reading the whole repo.</h1>
        <p className="section__lead">What exists today: operator scripts, the read-only CLI and the deployed contract entry points. Pick the layer you need, copy the commands, and check the route request shape before you sign anything. Testnet only.</p>
      </header>
      <BuildBody />
    </ScreenFrame>
  );
}
