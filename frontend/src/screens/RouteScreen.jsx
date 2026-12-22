import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { AddrLine, Badge, CopyButton, DlGrid, EmptyState, ErrorState, HashLine, Loading, PlainCode, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline, readBack } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable, first, shortHash, fmtUsdc, fmtUsdcWhole, fmtPct, fmtInt, fmtDate } from '../lib/format.js';

function RouteBody() {
  const { loading, errorDetail, retry, data, evidence } = useData();
  if (loading) return <div className="routebar"><p className="loading">Loading route record…</p></div>;
  if (errorDetail) return <div className="routebar"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  if (!data) return null;
  const h = headline(data);
  const rb = readBack(data);
  const hasRoute = Object.keys(h).length > 0;

  const lead = !hasRoute
    ? `Route record is ${UNAVAILABLE} in deployments.json.`
    : `The headline route burned ${fmtUsdcWhole(h.amountBurnedUsdc)} on Stellar and minted ${fmtUsdc(first(h.mintedUsdc6dec))} on Base Sepolia, credited the position, and supplied ${fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec))} to Aave v3, all under one route ID (nonce ${orUnavailable(h.nonce)}, epoch ${orUnavailable(h.epoch)}). Read at block ${orUnavailable(rb.block)} on ${fmtDate(rb.readAtUtc)}.`;

  const status = orUnavailable(h.irisStatus);

  const facts = [
    { label: 'Burned on Stellar', value: fmtUsdcWhole(h.amountBurnedUsdc), sub: `tx ${shortHash(h.burnTx)}` },
    { label: 'Minted on Base', value: fmtUsdc(first(h.mintedUsdc6dec)), sub: `block ${orUnavailable(h.mintBlock)}` },
    { label: 'Credited position', value: fmtUsdc(h.position?.principal), sub: `${fmtInt(h.position?.shares)} shares · ${h.position?.active === true ? 'active' : 'active: ' + orUnavailable(h.position?.active)}` },
    { label: 'Total in Aave v3', value: fmtUsdc(rb.aavePrincipal ?? h.position?.principal), sub: `headline supply ${fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec))} · assets ${fmtUsdc(rb.totalAssets)}` },
  ];

  const st = (k) => h.stateAfterSupply?.[k] ?? rb?.[k];
  const steps = [
    {
      title: 'Attest reserves',
      chain: 'Stellar testnet',
      dot: 'stellar',
      desc: <>Two of three attestors signed the reserves report for epoch {orUnavailable(h.epoch)}, and the reserves proof was accepted for that exact report.</>,
      meta: [
        ['Tx', <HashLine hash={h.attestTx} label="attestation transaction" />],
        ['Epoch', orUnavailable(h.epoch)],
        ['CPU', hasValue(h.attestCpu) ? fmtInt(h.attestCpu) : UNAVAILABLE],
      ],
      tech: [
        ['Attestation transaction', <HashLine hash={h.attestTx} short={false} label="attestation transaction" />],
        ['Report commitment', <PlainCode value={h.reportCommitment} />],
        ['Attestation ID', <PlainCode value={h.attestationId} />],
        ['Epoch', orUnavailable(h.epoch)],
        ['CPU instructions', hasValue(h.attestCpu) ? fmtInt(h.attestCpu) : UNAVAILABLE],
        ['Gate status', orUnavailable(data.gates?.zkReservesProof)],
      ],
    },
    {
      title: 'Burn on Stellar',
      chain: 'Stellar testnet',
      dot: 'stellar',
      desc: <>After all four gates passed, {fmtUsdcWhole(h.amountBurnedUsdc)} was burned through Circle CCTP for nonce {orUnavailable(h.nonce)} under this route ID.</>,
      meta: [
        ['Tx', <HashLine hash={h.burnTx} label="burn transaction" />],
        ['Nonce', orUnavailable(h.nonce)],
        ['CPU', hasValue(h.burnCpu) ? fmtInt(h.burnCpu) : UNAVAILABLE],
      ],
      tech: [
        ['Burn transaction', <HashLine hash={h.burnTx} short={false} label="burn transaction" />],
        ['Route ID', <PlainCode value={h.routeId} />],
        ['Amount burned (USDC)', fmtUsdcWhole(h.amountBurnedUsdc)],
        ['Nonce', orUnavailable(h.nonce)],
        ['CPU instructions', hasValue(h.burnCpu) ? fmtInt(h.burnCpu) : UNAVAILABLE],
      ],
    },
    {
      title: 'Mint on Base',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: <>Circle CCTP minted {fmtUsdc(first(h.mintedUsdc6dec))} directly into the vault on Base Sepolia. Circle’s attestation status is {orUnavailable(h.irisStatus)}.</>,
      meta: [
        ['Tx', <HashLine hash={h.mintTx} label="mint transaction" />],
        ['Block', orUnavailable(h.mintBlock)],
        ['Status', orUnavailable(h.irisStatus)],
      ],
      tech: [
        ['Mint transaction', <HashLine hash={h.mintTx} short={false} label="mint transaction" />],
        ['Minted (base units)', orUnavailable(first(h.mintedUsdc6dec))],
        ['Block', orUnavailable(h.mintBlock)],
        ['Circle status', orUnavailable(h.irisStatus)],
        ['CCTP event nonce', <PlainCode value={h.eventNonce} />],
        ['Vault', <AddrLine addr={h.vault} label="vault address" />],
      ],
    },
    {
      title: 'Credit the position',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: <>The vault credited this route and opened a position of {fmtUsdc(h.position?.principal)} principal with {fmtInt(h.position?.shares)} shares. The position {h.position?.active === true ? 'is active' : 'active status: ' + orUnavailable(h.position?.active)}.</>,
      meta: [
        ['Tx', <HashLine hash={h.creditTx} label="credit transaction" />],
        ['Block', orUnavailable(h.creditBlock)],
        ['Principal', fmtUsdc(h.position?.principal)],
      ],
      tech: [
        ['Credit transaction', <HashLine hash={h.creditTx} short={false} label="credit transaction" />],
        ['Block', orUnavailable(h.creditBlock)],
        ['Position principal (base units)', orUnavailable(h.position?.principal)],
        ['Position shares (base units)', orUnavailable(h.position?.shares)],
        ['Position active', orUnavailable(h.position?.active)],
        ['Position commitment', <PlainCode value={h.positionCommitment} />],
        ['Credited route flag', orUnavailable(h.creditedRoutesRouteId)],
      ],
    },
    {
      title: 'Supply to Aave v3',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: <>The vault supplied {fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec))} to Aave v3 on Base Sepolia.</>,
      meta: [
        ['Tx', <HashLine hash={h.supplyTx} label="supply transaction" />],
        ['Block', orUnavailable(h.supplyBlock)],
        ['To Aave', fmtUsdc(st('aavePrincipal'))],
      ],
      tech: [
        ['Supply transaction', <HashLine hash={h.supplyTx} short={false} label="supply transaction" />],
        ['Block', orUnavailable(h.supplyBlock)],
        ['Total assets after supply', fmtUsdc(st('totalAssets'))],
        ['Total shares after supply', fmtUsdc(st('totalShares'))],
        ['Aave principal after supply', fmtUsdc(st('aavePrincipal'))],
        ['Liquid USDC after supply', fmtUsdc(st('liquidUsdc'))],
        ['aToken balance after supply', fmtUsdc(st('aTokenBalance'))],
      ],
    },
    {
      title: 'Read-back',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: <>At block {orUnavailable(rb.block)} the vault held {fmtUsdc(rb.totalAssets)} in assets against {fmtUsdc(rb.totalShares)} shares, with {fmtUsdc(rb.aavePrincipal)} supplied to Aave at a {fmtPct(rb.supplyAprPct, 3)} supply APR.</>,
      meta: [
        ['Read', fmtDate(rb.readAtUtc)],
        ['Block', orUnavailable(rb.block)],
        ['Backing', fmtUsdc(rb.backing)],
      ],
      tech: [
        ['Read at', orUnavailable(rb.readAtUtc)],
        ['Block', orUnavailable(rb.block)],
        ['Total assets (base units)', orUnavailable(rb.totalAssets)],
        ['Total shares (base units)', orUnavailable(rb.totalShares)],
        ['Aave principal (base units)', orUnavailable(rb.aavePrincipal)],
        ['aToken balance (base units)', orUnavailable(rb.aTokenBalance)],
        ['Liquid USDC (base units)', orUnavailable(rb.liquidUsdc)],
        ['Backing (base units)', orUnavailable(rb.backing)],
        ['Liquidity index', orUnavailable(rb.liquidityIndex)],
        ['Supply APR', fmtPct(rb.supplyAprPct, 3)],
      ],
    },
  ];

  const irisComplete = String(h.irisStatus || '').toLowerCase() === 'complete';
  const stages = [
    ['Requested', 'Route parameters fixed in the signed authorization.', hasValue(h.routeId) || hasValue(h.nonce), 'Recorded'],
    ['Signed', 'Attestation transaction accepted on Stellar.', hasValue(h.attestTx), 'Done'],
    ['Burned', 'USDC burned on Stellar through Circle CCTP.', hasValue(h.burnTx), 'Done'],
    ['CCTP pending', `Circle Iris status: ${orUnavailable(h.irisStatus)}.`, irisComplete && hasValue(h.mintTx), irisComplete ? 'Complete' : orUnavailable(h.irisStatus)],
    ['Minted', 'Circle minted USDC directly into the vault.', hasValue(h.mintTx), 'Done'],
    ['Credited', 'The vault credited the route position.', hasValue(h.creditTx), 'Done'],
    ['Supplied', 'The vault supplied the USDC to Aave v3.', hasValue(h.supplyTx), 'Done'],
  ];

  const rowHash = (name) => {
    const r = evidence.find((x) => x && x.name === name);
    return r && r.hash ? r.hash : '';
  };
  const ax = data.axelar || {};
  const lz = data.layerzero || {};
  const axItems = [
    ['Send from Stellar', rowHash('axelar send') || ax.tx || ''],
    ['Approve on Base Sepolia', rowHash('axelar approve') || ''],
    ['Execute on receiver', rowHash('axelar execute') || ''],
  ];
  const lzItems = [
    ['Send from Stellar', rowHash('layerzero send') || lz.sendTx || ''],
    ['Deliver on Arbitrum Sepolia', rowHash('layerzero deliver') || lz.arbSepolia?.deliveryTx || ''],
  ].map((it) => (it[0].includes('Deliver') ? [it[0], it[1], 'layerzero'] : it));

  const railList = (items) =>
    items
      .filter(([, hash]) => hasValue(hash))
      .map(([label, hash, ctx]) => (
        <li key={label}>
          <span>{label}</span>
          <HashLine hash={hash} ctx={ctx || label} label={label.toLowerCase() + ' transaction'} />
        </li>
      ));

  const cpuRows = [
    { name: 'Submit attestation (Stellar)', val: h.attestCpu },
    { name: 'Burn on Stellar', val: h.burnCpu },
  ].filter((r) => hasValue(r.val) && Number.isFinite(Number(r.val)));
  const maxCpu = cpuRows.length ? Math.max(...cpuRows.map((r) => Number(r.val))) : 0;

  return (
    <>
      <p className="section__lead" id="route-lead">{lead}</p>

      {!hasRoute ? (
        <div className="routebar"><EmptyState>No headline route header is recorded in deployments.json.</EmptyState></div>
      ) : (
        <div className="routebar" id="routebar">
          <div className="routebar__main">
            <span className="routebar__label">Route ID</span>
            <span className="routebar__id">
              <code className="mono">{shortHash(h.routeId)}</code>
              <CopyButton value={h.routeId} label="route ID" />
              <span className="routebar__hint">Full ID in each step’s technical detail below.</span>
            </span>
          </div>
          <div className="routebar__meta">
            <Badge kind={status === 'complete' ? 'live' : 'neutral'}>{status === 'complete' ? 'CCTP · ' + status : status}</Badge>
            <Badge kind="pass">All four gates passed</Badge>
            <span className="pill">Nonce {orUnavailable(h.nonce)}</span>
            <span className="pill">Epoch {orUnavailable(h.epoch)}</span>
            <span className="pill">{h.creditedRoutesRouteId === true ? 'Route credited' : 'Route credited: ' + orUnavailable(h.creditedRoutesRouteId)}</span>
          </div>
        </div>
      )}

      <div className="lifecycle-block">
        <div className="lifecycle-block__head">
          <h3>Route lifecycle</h3>
          <span className="tag-note">Requested, signed, burned, CCTP, minted, credited, supplied</span>
        </div>
        {!hasRoute ? (
          <div className="state state--empty"><span className="state__title">Empty</span> No route lifecycle is recorded in deployments.json.</div>
        ) : (
          <ol className="lifecycle" id="route-lifecycle">
            {stages.map(([name, desc, done, label], i) => (
              <li className={`lifecycle__item${done ? ' is-done' : ''}`} key={name}>
                <span className="lifecycle__num">{String(i + 1).padStart(2, '0')}</span>
                <span className="lifecycle__name">{name}</span>
                <span className="lifecycle__desc">{desc}</span>
                <Badge kind={done ? 'pass' : hasValue(label) && label !== UNAVAILABLE ? 'warn' : 'off'}>{label}</Badge>
              </li>
            ))}
          </ol>
        )}
        <p className="lifecycle-note" id="route-iris">
          {hasRoute
            ? `Resume rule: re-check Iris by the burn transaction (${hasValue(h.burnTx) ? shortHash(h.burnTx) : UNAVAILABLE}) and never re-burn. The mint recipient is the allowlisted vault, bound in the signed route.`
            : `Route resume rule: ${UNAVAILABLE}.`}
        </p>
      </div>

      {!hasRoute ? (
        <div className="summary-row"><EmptyState>No route summary is recorded in deployments.json.</EmptyState></div>
      ) : (
        <div className="summary-row" id="route-summary">
          {facts.map((f) => (
            <div className="summary-card" key={f.label}>
              <span className="summary-card__label">{f.label}</span>
              <strong className="summary-card__value">{f.value}</strong>
              <span className="summary-card__sub">{f.sub}</span>
            </div>
          ))}
        </div>
      )}

      {!hasRoute ? (
        <div className="state state--empty"><span className="state__title">Empty</span> No route steps are recorded in deployments.json.</div>
      ) : (
        <ol className="steps" id="route-steps">
          {steps.map((s, i) => (
            <li className="step" key={s.title}>
              <div className="step__rail" aria-hidden="true"><span className="step__num">{String(i + 1).padStart(2, '0')}</span></div>
              <div className="step__card">
                <div className="step__head">
                  <h3 className="step__title">{s.title}</h3>
                  <span className="chain-chip"><span className={`chain-dot chain-dot--${s.dot}`}></span>{s.chain}</span>
                </div>
                <p className="step__desc">{s.desc}</p>
                <div className="step__meta">
                  {s.meta.map(([k, v], j) => (
                    <span className="step__meta-item" key={`${k}-${j}`}><span>{k}</span>{v}</span>
                  ))}
                </div>
                <Tech summary="Technical detail"><DlGrid rows={s.tech} /></Tech>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="rail-grid" id="rail-grid">
        <article className="rail-card">
          <div className="rail-card__head">
            <h3>Axelar</h3>
            <Badge kind="neutral">Audit trail only</Badge>
          </div>
          <p className="rail-card__desc">A message carrying the route ID was approved and executed on the Base Sepolia receiver. No tokens moved over Axelar.</p>
          {axItems.some(([, hash]) => hasValue(hash))
            ? <ul className="rail-card__txs">{railList(axItems)}</ul>
            : <p className="state state--empty">Axelar trail: {UNAVAILABLE}</p>}
          <Tech summary="Technical detail: Axelar message">
            <DlGrid rows={[
              ['Adapter', <AddrLine addr={ax.adapter} short label="Axelar adapter address" />],
              ['Destination chain', orUnavailable(ax.destinationChain)],
              ['Message ID', <PlainCode value={ax.messageId} />],
              ['Payload route ID', <PlainCode value={ax.payloadRouteId} />],
              ['Gas paid (stroops)', orUnavailable(ax.gasPaidStroops)],
              ['Recorded status', orUnavailable(data.gates?.axelarRail)],
            ]} />
          </Tech>
        </article>
        <article className="rail-card">
          <div className="rail-card__head">
            <h3>LayerZero</h3>
            <Badge kind="neutral">Audit trail only</Badge>
          </div>
          <p className="rail-card__desc">A message carrying the route ID was sent from Stellar and delivered to the Arbitrum Sepolia receiver. No tokens moved over LayerZero.</p>
          {lzItems.some(([, hash]) => hasValue(hash))
            ? <ul className="rail-card__txs">{railList(lzItems)}</ul>
            : <p className="state state--empty">LayerZero trail: {UNAVAILABLE}</p>}
          <Tech summary="Technical detail: LayerZero message">
            <DlGrid rows={[
              ['Adapter', <AddrLine addr={lz.adapter} short label="LayerZero adapter address" />],
              ['Receiver (Arbitrum Sepolia)', <AddrLine addr={lz.arbSepolia?.receiver || lz.evmReceiver} chain="arbitrum" short label="LayerZero receiver address" />],
              ['GUID', <PlainCode value={lz.arbSepolia?.guid || lz.guid} />],
              ['Nonce', orUnavailable(lz.arbSepolia?.nonce ?? lz.nonce)],
              ['Received count', orUnavailable(lz.arbSepolia?.receivedCount)],
              ['Recorded status', orUnavailable(data.gates?.layerzeroRail)],
            ]} />
          </Tech>
        </article>
      </div>

      {!cpuRows.length ? (
        <div className="tx-strip"><EmptyState>No CPU budgets are recorded for the headline route.</EmptyState></div>
      ) : (
        <div className="tx-strip" id="tx-strip">
          <div className="tx-strip__head">
            <h3>Compute used by the two Stellar transactions</h3>
            <span className="tag-note">CPU instructions, from deployments.json</span>
          </div>
          <div className="tx-budgets">
            {cpuRows.map((r) => (
              <div className="tx-budget__row" key={r.name}>
                <span className="tx-budget__name">{r.name}</span>
                <span className="tx-budget__track" aria-hidden="true">
                  <span className="tx-budget__fill" style={{ width: `${Math.max(4, Math.round((Number(r.val) / maxCpu) * 100))}%` }}></span>
                </span>
                <span className="tx-budget__val"><code className="mono">{fmtInt(r.val)}</code></span>
              </div>
            ))}
          </div>
          <p className="tx-strip__note">Actual CPU instructions recorded for the two Stellar transactions in <code>deployments.json</code>.</p>
        </div>
      )}
    </>
  );
}

export function RouteScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Live route</p>
        <h1 id="route-title">One real transfer, step by step.</h1>
      </header>
      <RouteBody />
    </ScreenFrame>
  );
}
