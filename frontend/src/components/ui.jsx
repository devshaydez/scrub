import { useEffect, useRef, useState } from 'react';
import { useUi } from '../lib/context.jsx';
import { explorerAddr, explorerTx, shortHash, UNAVAILABLE, hasValue } from '../lib/format.js';
import { statusKind } from '../lib/derive.js';

export function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
      <path d="M10.5 5.5V3.7c0-.66-.54-1.2-1.2-1.2H3.7c-.66 0-1.2.54-1.2 1.2v5.6c0 .66.54 1.2 1.2 1.2h1.8" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

export function ExtIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6" />
    </svg>
  );
}

export function CopyButton({ value, label = 'value', className = 'icon-btn' }) {
  const { copyText } = useUi();
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  if (!hasValue(value)) return null;
  const accessible = `Copy ${label}`;
  const onClick = async () => {
    const ok = await copyText(value);
    if (!ok) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button
      className={`${className}${copied ? ' is-copied' : ''}`}
      type="button"
      onClick={onClick}
      aria-label={accessible}
      title={accessible}
    >
      <span className="ico-copy"><CopyIcon /></span>
      <span className="ico-check"><CheckIcon /></span>
    </button>
  );
}

export function StatusText({ children, kind = 'neutral' }) {
  return <span className={`status-text status-text--${kind}`}>{children}</span>;
}

export function StatusLabel({ value, recorded = false }) {
  if (recorded) {
    const s = String(value ?? '').toLowerCase();
    if (s.startsWith('real')) return <StatusText kind="pass">Passed on the recorded route</StatusText>;
  }
  const st = statusKind(value);
  return <StatusText kind={st.kind}>{st.text}</StatusText>;
}

export function Tech({ summary, children, id = '', className = '', open = false }) {
  return (
    <details className={`tech${className ? ' ' + className : ''}`} id={id || undefined} open={open || undefined}>
      <summary>{summary}</summary>
      <div className="tech__body">{children}</div>
    </details>
  );
}

export function HashLine({ hash, ctx = '', short = true, label = 'transaction hash', explorer = true }) {
  if (!hasValue(hash)) return <span className="muted">{UNAVAILABLE}</span>;
  const href = explorer ? explorerTx(hash, ctx) : null;
  return (
    <span className="hashline">
      <code className="mono">{short ? shortHash(hash) : hash}</code>
      <CopyButton value={hash} label={label} />
      {href ? (
        <a className="icon-btn icon-btn--ext" href={href} target="_blank" rel="noopener" aria-label={`${label} in explorer`} title={`${label} in explorer`}>
          <ExtIcon />
        </a>
      ) : null}
    </span>
  );
}

export function AddrLine({ addr, chain = '', short = false, label = 'address' }) {
  if (!hasValue(addr)) return <span className="muted">{UNAVAILABLE}</span>;
  const href = explorerAddr(addr, chain);
  return (
    <span className="hashline">
      <code className="mono">{short ? shortHash(addr) : addr}</code>
      <CopyButton value={addr} label={label} />
      {href ? (
        <a className="icon-btn icon-btn--ext" href={href} target="_blank" rel="noopener" aria-label={`${label} in explorer`} title={`${label} in explorer`}>
          <ExtIcon />
        </a>
      ) : null}
    </span>
  );
}

export function PlainCode({ value }) {
  if (!hasValue(value)) return <span className="muted">{UNAVAILABLE}</span>;
  return (
    <span className="hashline">
      <code className="mono">{value}</code>
      <CopyButton value={value} label="value" />
    </span>
  );
}

export function CmdLine({ text, label }) {
  return (
    <div className="cmd">
      <code>{text}</code>
      <CopyButton value={text} label={label} />
    </div>
  );
}

export function Loading({ children = 'Loading…' }) {
  return <p className="loading">{children}</p>;
}

export function EmptyState({ title = 'Empty', children }) {
  return (
    <div className="state state--empty">
      <span className="state__title">{title}</span> {children}
    </div>
  );
}

export function ErrorState({ detail = '', onRetry }) {
  return (
    <div className="state state--error" role="alert">
      <span className="state__title">Unavailable</span> Could not read this from <code>deployments.json</code>.
      {detail ? <> <span className="state__detail">{detail}</span></> : null}{' '}
      {onRetry ? <button className="textlink state__retry" type="button" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}

export function ExtLink({ href, children }) {
  return (
    <a className="textlink" href={href} target="_blank" rel="noopener">
      {children} <ExtIcon />
    </a>
  );
}

export function DlGrid({ rows }) {
  const items = rows.filter((r) => r && hasValue(r[1]) && r[1] !== UNAVAILABLE);
  if (!items.length) return <span className="muted">{UNAVAILABLE}</span>;
  return (
    <dl className="tech__grid">
      {items.map(([k, v], i) => (
        <div key={`${k}-${i}`}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
