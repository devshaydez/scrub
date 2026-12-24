import { useMemo, useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { DlGrid, EmptyState, ErrorState, ExtLink, HashLine, Loading, PlainCode, StatusText, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { extraBlockedEvidence, filterEvidence } from '../lib/derive.js';
import { UNAVAILABLE, clean, fmtInt, orUnavailable } from '../lib/format.js';

const GATE_TABS = [
  { key: 'all', label: 'All' },
  { key: 'Proof', label: 'Proof' },
  { key: 'Prices', label: 'Prices' },
  { key: 'Signatures', label: 'Signatures' },
  { key: 'Rules', label: 'Rules' },
];

function AttacksTab({ attacks, evidence }) {
  const [filter, setFilter] = useState('all');

  const counts = useMemo(() => {
    const c = { all: attacks.length, Proof: 0, Prices: 0, Signatures: 0, Rules: 0 };
    attacks.forEach((a) => {
      if (c[a.gate] !== undefined) c[a.gate] += 1;
    });
    return c;
  }, [attacks]);

  const list = attacks.filter((a) => filter === 'all' || a.gate === filter);
  const extra = extraBlockedEvidence(attacks, evidence);

  return (
    <div>
      <div className="filter-bar">
        <div className="chips" role="group" aria-label="Filter bad transfers by gate">
          {GATE_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`chip${filter === t.key ? ' is-active' : ''}`}
              aria-pressed={filter === t.key}
              onClick={() => setFilter(t.key)}
            >
              {t.label} <span>{counts[t.key] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>
      <p className="filter-count" role="status" aria-live="polite">
        Showing {list.length} of {attacks.length} bad transfers{filter === 'all' ? '' : ` · gate: ${filter}`}. All blocked before any USDC moved.
      </p>

      {!list.length ? (
        <EmptyState>No bad transfers recorded in this gate filter.</EmptyState>
      ) : (
        <div className="attack-list">
          {list.map((a) => (
            <article className="attack-row" key={a.name}>
              <div className="attack-row__top">
                <h3 className="attack-row__name">{a.name}</h3>
                <span className="attack-row__meta">
                  {a.gate} gate · <StatusText kind="blocked">{a.result === 'BLOCKED' ? 'Blocked' : orUnavailable(a.result)}</StatusText>
                </span>
              </div>
              <p className="attack-row__plain">{a.plain}</p>
              <p className="attack-row__ev">
                <span>Evidence</span>
                {a.hash ? (
                  <HashLine hash={a.hash} ctx={a.name} label={`${a.name} transaction`} />
                ) : (
                  <span className="muted">Refused at proving time; no transaction can exist</span>
                )}
              </p>
              <Tech summary="Technical detail">
                <DlGrid
                  rows={[
                    ['Contract rule', <PlainCode value={a.gateRaw} />],
                    ['Raw result', <PlainCode value={a.detail || UNAVAILABLE} />],
                    ['Expected', <PlainCode value={a.expected || 'BLOCKED'} />],
                  ]}
                />
              </Tech>
            </article>
          ))}
        </div>
      )}

      {extra.length ? (
        <Tech summary={`Also tested: ${extra.length} additional blocked evidence rows`} className="tech--block">
          <ul className="also-list">
            {extra.map((r) => (
              <li key={r.name}>
                <span className="also-list__name">{r.name}</span>
                <StatusText kind="blocked">Blocked</StatusText>
                {r.hash ? <HashLine hash={r.hash} ctx={r.name} label={`${r.name} transaction`} /> : null}
              </li>
            ))}
          </ul>
        </Tech>
      ) : null}
    </div>
  );
}

function EvidenceTab({ data, evidence }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const pass = evidence.filter((r) => r && r.result === 'PASS').length;
    const blocked = evidence.filter((r) => r && r.result === 'BLOCKED').length;
    return { all: evidence.length, pass, blocked };
  }, [evidence]);

  const list = useMemo(() => filterEvidence(evidence, filter, query), [evidence, filter, query]);
  const em = data?.evidenceMatrix || {};

  return (
    <div>
      <div className="filter-bar">
        <div className="chips" role="group" aria-label="Filter evidence by result">
          <button type="button" className={`chip${filter === 'all' ? ' is-active' : ''}`} onClick={() => setFilter('all')}>
            All <span>{counts.all}</span>
          </button>
          <button type="button" className={`chip${filter === 'PASS' ? ' is-active' : ''}`} onClick={() => setFilter('PASS')}>
            Passed <span>{counts.pass}</span>
          </button>
          <button type="button" className={`chip${filter === 'BLOCKED' ? ' is-active' : ''}`} onClick={() => setFilter('BLOCKED')}>
            Blocked <span>{counts.blocked}</span>
          </button>
        </div>
        <label className="search-box">
          <span className="sr-only">Filter scenarios</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="m10.5 10.5 3 3" />
          </svg>
          <input
            type="search"
            placeholder="Filter scenarios..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <p className="filter-count" role="status" aria-live="polite">
        Showing {list.length} of {fmtInt(em.total ?? evidence.length)} checks
        {em.updated ? ` · updated ${em.updated}` : ''}
        {query ? ` · matching "${clean(query)}"` : ''}.
      </p>

      <div className="table-wrap">
        <table className="data-table" aria-label="Evidence matrix rows">
          <thead>
            <tr>
              <th scope="col">Scenario</th>
              <th scope="col">Result</th>
              <th scope="col">Transaction</th>
            </tr>
          </thead>
          <tbody>
            {!list.length ? (
              <tr>
                <td colSpan="3" className="muted">
                  No scenarios match this filter.{' '}
                  <button type="button" className="textlink" onClick={() => { setFilter('all'); setQuery(''); }}>
                    Clear filters
                  </button>
                </td>
              </tr>
            ) : (
              list.map((r) => {
                const pass = r.result === 'PASS';
                return (
                  <tr key={r.name}>
                    <td data-label="Scenario">
                      <span className="rowtitle">{orUnavailable(r.name)}</span>
                      {r.detail ? <Tech summary="Technical detail"><p>{r.detail}</p></Tech> : null}
                    </td>
                    <td data-label="Result">
                      <StatusText kind={pass ? 'pass' : r.result === 'BLOCKED' ? 'blocked' : 'neutral'}>
                        {pass ? 'Passed' : r.result === 'BLOCKED' ? 'Blocked' : orUnavailable(r.result)}
                      </StatusText>
                    </td>
                    <td data-label="Transaction">
                      {r.hash ? (
                        <HashLine hash={r.hash} ctx={r.name || ''} label={`${r.name || 'evidence'} transaction`} />
                      ) : (
                        <span className="muted">No tx on this row</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="source-row">
        <ExtLink href="../deployments.json">Open raw deployments.json</ExtLink>
      </div>
    </div>
  );
}

function ErrorsTab({ errors, errorsError, errorsNote, retry }) {
  if (errorsError) return <ErrorState detail={errorsError} onRetry={retry} />;
  if (!errors.length) return <EmptyState>No error definitions loaded from errors.json.</EmptyState>;

  return (
    <div>
      <div className="table-wrap">
        <table className="data-table" aria-label="Contract error registry">
          <thead>
            <tr>
              <th scope="col">Plain-English meaning</th>
              <th scope="col">Next action</th>
              <th scope="col">Contract code</th>
            </tr>
          </thead>
          <tbody>
            {errors.map((e) => (
              <tr key={`${e.code}-${e.name}`}>
                <td data-label="Meaning"><span className="rowtitle">{orUnavailable(e.message)}</span></td>
                <td data-label="Next action">{orUnavailable(e.nextAction)}</td>
                <td data-label="Code"><code className="mono">#{orUnavailable(e.code)} {orUnavailable(e.name)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="table-note">{errorsNote || 'Bad ML-DSA-65 signatures trap in the Soroban CAP-87 host verifier and deliberately have no contract error code.'}</p>
      <div className="source-row">
        <ExtLink href="../errors.json">Open errors.json</ExtLink>
      </div>
    </div>
  );
}

export function AttackScreen({ screen, route, navigate }) {
  const { loading, errorDetail, retry, data, attacks, evidence, errors, errorsError, errorsNote } = useData();
  const activeTab = route?.subTab === 'evidence' ? 'evidence' : route?.subTab === 'errors' ? 'errors' : 'attacks';

  const switchTab = (next) => {
    navigate(next === 'evidence' ? '/evidence' : next === 'errors' ? '/errors' : '/attacks');
  };

  return (
    <ScreenFrame screen={screen}>
      <header className="screen-head">
        <h1 id="attacks-title">Bad transfers, and the exact gate that stopped each one.</h1>
        <p className="screen-head__lead">
          Every attack row links directly to the failed on-chain transaction on testnet (except reserves below liabilities, where no valid proof can even be generated).
        </p>
      </header>

      <div className="tab-bar" role="tablist" aria-label="Security dossier views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'attacks'}
          className={`tab-btn${activeTab === 'attacks' ? ' is-active' : ''}`}
          onClick={() => switchTab('attacks')}
        >
          Attack Lab <span className="tab-btn__count">{attacks.length || 17}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'evidence'}
          className={`tab-btn${activeTab === 'evidence' ? ' is-active' : ''}`}
          onClick={() => switchTab('evidence')}
        >
          Evidence Matrix <span className="tab-btn__count">{evidence.length || 41}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'errors'}
          className={`tab-btn${activeTab === 'errors' ? ' is-active' : ''}`}
          onClick={() => switchTab('errors')}
        >
          Error Registry <span className="tab-btn__count">{errors.length || ''}</span>
        </button>
      </div>

      {loading ? (
        <Loading>Loading security evidence...</Loading>
      ) : errorDetail ? (
        <ErrorState detail={errorDetail} onRetry={retry} />
      ) : activeTab === 'attacks' ? (
        <AttacksTab attacks={attacks} evidence={evidence} />
      ) : activeTab === 'evidence' ? (
        <EvidenceTab data={data} evidence={evidence} />
      ) : (
        <ErrorsTab errors={errors} errorsError={errorsError} errorsNote={errorsNote} retry={retry} />
      )}
    </ScreenFrame>
  );
}
