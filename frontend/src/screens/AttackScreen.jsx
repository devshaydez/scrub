import { useMemo, useState } from 'react';
import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { Badge, DlGrid, EmptyState, ErrorState, HashLine, Loading, PlainCode, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { extraBlockedEvidence } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable, fmtInt } from '../lib/format.js';

const GATE_TABS = [
  { key: 'all', label: 'All', countKey: 'all' },
  { key: 'Proof', label: 'Proof', countKey: 'proof' },
  { key: 'Prices', label: 'Prices', countKey: 'prices' },
  { key: 'Signatures', label: 'Signatures', countKey: 'signatures' },
  { key: 'Rules', label: 'Rules', countKey: 'rules' },
];

function AttacksBody() {
  const { loading, errorDetail, retry, data, attacks, evidence } = useData();
  const [filter, setFilter] = useState('all');

  const counts = useMemo(() => {
    const c = { all: attacks.length, Proof: 0, Prices: 0, Signatures: 0, Rules: 0 };
    attacks.forEach((a) => { if (c[a.gate] !== undefined) c[a.gate] += 1; });
    return c;
  }, [attacks]);

  if (loading) return <div className="attack-grid"><Loading>Loading bad transfers…</Loading></div>;
  if (errorDetail) return <div className="attack-grid"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  if (!data) return null;

  const list = attacks.filter((a) => filter === 'all' || a.gate === filter);
  const lead = attacks.length
    ? `${attacks.length} bad transfers were attempted against the contracts. ${attacks.filter((a) => a.result === 'BLOCKED').length} of ${attacks.length} were blocked before any money moved.`
    : `Attack results are ${UNAVAILABLE} in deployments.json.`;

  const extra = extraBlockedEvidence(attacks, evidence);
  const t = data.tests || {};
  const em = data.evidenceMatrix || {};
  const testParts = [];
  if (hasValue(t.total)) {
    testParts.push(
      <span key="tests">
        <strong>{fmtInt(t.total)} tests</strong> in the repository ({fmtInt(t.contract)} contract, {fmtInt(t.cli)} CLI, {fmtInt(t.circuit)} circuit, {fmtInt(t.evm)} EVM{hasValue(t.ops) ? `, ${fmtInt(t.ops)} ops` : ''})
      </span>
    );
  } else {
    testParts.push(<span key="tests">Test totals: {UNAVAILABLE}</span>);
  }
  if (hasValue(em.total)) {
    testParts.push(
      <span key="evidence">
        <strong>{fmtInt(em.total)} evidence rows</strong>: {fmtInt(em.pass)} passed, {fmtInt(em.blocked)} blocked (updated {orUnavailable(em.updated)})
      </span>
    );
  } else {
    testParts.push(<span key="evidence">Evidence totals: {UNAVAILABLE}</span>);
  }

  return (
    <>
      <p className="section__lead">{lead}</p>

      <div className="evidence-controls">
        <div className="chips" role="group" aria-label="Filter bad transfers by gate">
          {GATE_TABS.map((tab) => (
            <button
              key={tab.key}
              className={`chip${filter === tab.key ? ' is-active' : ''}`}
              type="button"
              aria-pressed={filter === tab.key}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label} <span>{tab.countKey === 'all' ? attacks.length : counts[tab.key] || 0}</span>
            </button>
          ))}
        </div>
      </div>
      <p className="evidence-count" role="status" aria-live="polite">
        {attacks.length
          ? `Showing ${filter === 'all' ? attacks.length : counts[filter] || 0} of ${attacks.length} bad transfers${filter === 'all' ? '' : ' · gate: ' + filter}. All were blocked before money moved.`
          : 'No attack results are recorded.'}
      </p>

      <div className="attack-grid" id="attack-grid">
        {!attacks.length ? (
          <EmptyState>No attack results are recorded in deployments.json yet.</EmptyState>
        ) : !list.length ? (
          <EmptyState>No bad transfers in the {filter} gate were recorded.</EmptyState>
        ) : (
          <div className="attack-scroll" tabIndex="0" role="region" aria-label="Blocked bad transfers">
            {list.map((a) => (
              <article className="attack-row" key={a.name}>
                <div className="attack-row__top">
                  <h3 className="attack-row__name">{a.name}</h3>
                  <span className="attack-row__badges">
                    <Badge kind="neutral">{a.gate} gate</Badge>
                    <Badge kind={a.result === 'BLOCKED' ? 'blocked' : 'neutral'}>
                      {a.result === 'BLOCKED' ? 'Blocked' : orUnavailable(a.result)}
                    </Badge>
                  </span>
                </div>
                <p className="attack-row__plain">{a.plain}</p>
                <p className="attack-row__ev">
                  <span>Evidence</span>
                  {a.hash
                    ? <HashLine hash={a.hash} ctx={a.name} label="attack transaction" />
                    : <span className="muted">No transaction; refused before money moved</span>}
                </p>
                <Tech summary="Technical detail">
                  <DlGrid rows={[
                    ['Contract rule', <PlainCode value={a.gateRaw} />],
                    ['Raw result', <PlainCode value={a.detail || UNAVAILABLE} />],
                    ['Expected pattern', <PlainCode value={a.expected || 'Recorded as BLOCKED'} />],
                  ]} />
                </Tech>
              </article>
            ))}
          </div>
        )}
      </div>

      <Tech summary={`Also tested: ${extra.length || 'more'} more bad attempts blocked`} className="tech--block" id="also-tested">
        {extra.length ? (
          <ul className="also-list">
            {extra.map((r) => (
              <li key={r.name}>
                <span className="also-list__name">{r.name}</span>
                <Badge kind="blocked">Blocked</Badge>{' '}
                {r.hash ? <HashLine hash={r.hash} ctx={r.name} label={r.name + ' transaction'} /> : null}
                {r.detail ? <Tech summary="Technical detail"><p>{r.detail}</p></Tech> : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState>No additional blocked tests are recorded in the evidence matrix.</EmptyState>
        )}
      </Tech>

      <p className="test-line">{testParts}.</p>
    </>
  );
}

export function AttackScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Attack lab</p>
        <h1 id="attacks-title">Bad transfers, and what stopped each one.</h1>
      </header>
      <AttacksBody />
    </ScreenFrame>
  );
}
