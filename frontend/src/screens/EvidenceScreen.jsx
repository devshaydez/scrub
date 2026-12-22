import { useMemo, useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { Badge, EmptyState, ErrorState, ExtLink, HashLine, Loading, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { filterEvidence } from '../lib/derive.js';
import { UNAVAILABLE, orUnavailable, fmtInt, clean } from '../lib/format.js';

function EvidenceBody() {
  const { loading, errorDetail, retry, data, evidence } = useData();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const pass = evidence.filter((r) => r && r.result === 'PASS').length;
    const blocked = evidence.filter((r) => r && r.result === 'BLOCKED').length;
    return { all: evidence.length, pass, blocked };
  }, [evidence]);
  const list = useMemo(() => filterEvidence(evidence, filter, query), [evidence, filter, query]);

  if (loading) return <div className="evidence-block"><p className="loading">Loading evidence matrix…</p></div>;
  if (errorDetail) return <div className="evidence-block"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  if (!data) return null;

  const em = data.evidenceMatrix || {};
  const lead = `${fmtInt(em.total ?? evidence.length)} checks recorded${em.updated ? ' (updated ' + em.updated + ')' : ''}: ${fmtInt(em.pass ?? counts.pass)} passed and ${fmtInt(em.blocked ?? counts.blocked)} blocked. Each row is one scenario run against the deployed contracts.`;
  const countText = evidence.length
    ? `Showing ${list.length} of ${counts.all} checks${filter === 'all' ? '' : ' · ' + (filter === 'PASS' ? 'passed' : 'blocked')}${query ? ' · matching “' + clean(query) + '”' : ''}.`
    : 'No evidence rows are recorded.';

  const clear = () => {
    setFilter('all');
    setQuery('');
  };

  return (
    <div className="evidence-block" id="evidence">
      <div className="evidence-block__head">
        <div>
          <h3>Evidence matrix</h3>
          <p className="section__lead">{lead}</p>
        </div>
        <ExtLink href="../deployments.json">Open the raw record</ExtLink>
      </div>

      <div className="evidence-controls">
        <div className="chips" role="group" aria-label="Filter evidence by result">
          <button className={`chip${filter === 'all' ? ' is-active' : ''}`} type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            All <span>{counts.all}</span>
          </button>
          <button className={`chip${filter === 'PASS' ? ' is-active' : ''}`} type="button" aria-pressed={filter === 'PASS'} onClick={() => setFilter('PASS')}>
            Passed <span>{counts.pass}</span>
          </button>
          <button className={`chip${filter === 'BLOCKED' ? ' is-active' : ''}`} type="button" aria-pressed={filter === 'BLOCKED'} onClick={() => setFilter('BLOCKED')}>
            Blocked <span>{counts.blocked}</span>
          </button>
        </div>
        <label className="search">
          <span className="sr-only">Filter evidence rows</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
          <input
            type="search"
            placeholder="Filter scenarios…"
            aria-label="Filter evidence scenarios"
            autoComplete="off"
            spellCheck="false"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <p className="evidence-count" role="status" aria-live="polite">{countText}</p>

      <div className="table-wrap table-scroll" tabIndex="0" role="region" aria-label="Evidence matrix results">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Scenario</th>
              <th scope="col">Result</th>
              <th scope="col">Transaction</th>
            </tr>
          </thead>
          <tbody>
            {!evidence.length ? (
              <tr><td colSpan="3" className="state state--empty"><span className="state__title">Empty</span> No evidence rows are recorded in deployments.json yet.</td></tr>
            ) : !list.length ? (
              <tr>
                <td colSpan="3" className="state state--empty">
                  <span className="state__title">No matches</span> No evidence rows match this filter{query ? ' and search' : ''}.{' '}
                  <button className="textlink" type="button" onClick={clear}>Clear filters</button>
                </td>
              </tr>
            ) : list.map((r) => {
              const pass = r.result === 'PASS';
              return (
                <tr key={r.name}>
                  <td data-label="Scenario">
                    <span className="rowtitle">{orUnavailable(r.name)}</span>
                    {r.detail ? <Tech summary="Technical detail"><p>{r.detail}</p></Tech> : null}
                  </td>
                  <td data-label="Result">
                    <Badge kind={pass ? 'pass' : r.result === 'BLOCKED' ? 'blocked' : 'neutral'}>
                      {pass ? 'Passed' : r.result === 'BLOCKED' ? 'Blocked' : orUnavailable(r.result)}
                    </Badge>
                  </td>
                  <td data-label="Transaction">
                    {r.hash
                      ? <HashLine hash={r.hash} ctx={r.name || ''} label={(r.name || 'evidence') + ' transaction'} />
                      : <span className="muted">No transaction on this row</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EvidenceScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Evidence matrix</p>
        <h1 id="evidence-title">Every recorded scenario, pass or blocked.</h1>
        <p className="section__lead">Each row is one scenario run against the deployed contracts. Filter by result or search by scenario name.</p>
      </header>
      <EvidenceBody />
    </ScreenFrame>
  );
}
