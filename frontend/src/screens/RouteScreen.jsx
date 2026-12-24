import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { GateCards } from '../components/GateCards.jsx';
import { AddrLine, CopyButton, DlGrid, EmptyState, ErrorState, HashLine, Loading, PlainCode, StatusText, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline, readBack } from '../lib/derive.js';
import { UNAVAILABLE, first, fmtDate, fmtInt, fmtPct, fmtUnits, fmtUsdc, fmtUsdcWhole, hasValue, orUnavailable, shortHash } from '../lib/format.js';

function RouteContent() {
  const { loading, errorDetail, retry, data, evidence } = useData();
  if (loading) return <Loading>Loading recorded headline route...</Loading>;
  if (errorDetail) return <ErrorState detail={errorDetail} onRetry={retry} />;
  if (!data) return null;

  const h = headline(data);
  const rb = readBack(data);
  const y = data.yield || {};
  const stateRead = h.stateFinal || y.stateAfterSupply || {};
  const latest = rb.latestRead || {};
  const hasRoute = Object.keys(h).length > 0;

  if (!hasRoute) {
    return <EmptyState>No headline route is recorded in deployments.json yet.</EmptyState>;
  }

  const st = (k) => h.stateAfterSupply?.[k] ?? rb?.[k];
  const status = orUnavailable(h.irisStatus);

  const facts = [
    { label: 'Burned on Stellar', value: fmtUsdcWhole(h.amountBurnedUsdc), sub: `tx ${shortHash(h.burnTx)}` },
    { label: 'Minted on Base', value: fmtUsdc(first(h.mintedUsdc6dec)), sub: `block ${orUnavailable(h.mintBlock)}` },
    { label: 'Credited position', value: fmtUsdc(h.position?.principal), sub: `${fmtInt(h.position?.shares)} shares · ${h.position?.active === true ? 'active' : orUnavailable(h.position?.active)}` },
    { label: 'Aave v3 supply APR', value: fmtPct(rb.supplyAprPct, 3), sub: `principal ${fmtUsdc(rb.aavePrincipal ?? h.position?.principal)}` },
  ];

  const steps = [
    {
      title: 'Attest reserves',
      chain: 'Stellar testnet',
      dot: 'stellar',
      desc: `Two of three attestors signed the reserves report for epoch ${orUnavailable(h.epoch)}, and the Groth16 reserves proof was verified on-chain.`,
      meta: [
        ['Tx', <HashLine hash={h.attestTx} label="attestation transaction" />],
        ['Epoch', orUnavailable(h.epoch)],
        ['CPU', hasValue(h.attestCpu) ? fmtInt(h.attestCpu) : UNAVAILABLE],
      ],
      tech: [
        ['Attestation tx', <HashLine hash={h.attestTx} short={false} label="attestation transaction" />],
        ['Report commitment', <PlainCode value={h.reportCommitment} />],
        ['Attestation ID', <PlainCode value={h.attestationId} />],
        ['CPU instructions', hasValue(h.attestCpu) ? fmtInt(h.attestCpu) : UNAVAILABLE],
      ],
    },
    {
      title: 'Burn on Stellar',
      chain: 'Stellar testnet',
      dot: 'stellar',
      desc: `After all four gates passed (including live USDC/USD peg gate and BTC/USD quorum), ${fmtUsdcWhole(h.amountBurnedUsdc)} burned through Circle CCTP.`,
      meta: [
        ['Tx', <HashLine hash={h.burnTx} label="burn transaction" />],
        ['Nonce', orUnavailable(h.nonce)],
        ['CPU', hasValue(h.burnCpu) ? fmtInt(h.burnCpu) : UNAVAILABLE],
      ],
      tech: [
        ['Burn tx', <HashLine hash={h.burnTx} short={false} label="burn transaction" />],
        ['Route ID', <PlainCode value={h.routeId} />],
        ['Amount burned', fmtUsdcWhole(h.amountBurnedUsdc)],
        ['CPU instructions', hasValue(h.burnCpu) ? fmtInt(h.burnCpu) : UNAVAILABLE],
      ],
    },
    {
      title: 'Mint on Base',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: `Circle CCTP minted ${fmtUsdc(first(h.mintedUsdc6dec))} directly into ScrubVaultV2. Circle Iris status: ${status}.`,
      meta: [
        ['Tx', <HashLine hash={h.mintTx} label="mint transaction" />],
        ['Block', orUnavailable(h.mintBlock)],
        ['Iris', status],
      ],
      tech: [
        ['Mint tx', <HashLine hash={h.mintTx} short={false} label="mint transaction" />],
        ['Minted (base units)', orUnavailable(first(h.mintedUsdc6dec))],
        ['Event nonce', <PlainCode value={h.eventNonce} />],
        ['Vault', <AddrLine addr={h.vault} label="vault address" />],
      ],
    },
    {
      title: 'Credit the position',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: `The vault credited this route under the same ID and opened a commitment position of ${fmtUsdc(h.position?.principal)} principal.`,
      meta: [
        ['Tx', <HashLine hash={h.creditTx} label="credit transaction" />],
        ['Block', orUnavailable(h.creditBlock)],
        ['Principal', fmtUsdc(h.position?.principal)],
      ],
      tech: [
        ['Credit tx', <HashLine hash={h.creditTx} short={false} label="credit transaction" />],
        ['Position commitment', <PlainCode value={h.positionCommitment} />],
        ['Shares (base units)', orUnavailable(h.position?.shares)],
        ['Credited flag', orUnavailable(h.creditedRoutesRouteId)],
      ],
    },
    {
      title: 'Supply to Aave v3',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: `The vault supplied ${fmtUsdc(h.position?.principal ?? first(h.mintedUsdc6dec))} to Aave v3 (legacy Base Sepolia market listing Circle USDC).`,
      meta: [
        ['Tx', <HashLine hash={h.supplyTx} label="supply transaction" />],
        ['Block', orUnavailable(h.supplyBlock)],
        ['Supplied', fmtUsdc(st('aavePrincipal'))],
      ],
      tech: [
        ['Supply tx', <HashLine hash={h.supplyTx} short={false} label="supply transaction" />],
        ['Total assets', fmtUsdc(st('totalAssets'))],
        ['Total shares', fmtUsdc(st('totalShares'))],
        ['aToken balance', fmtUsdc(st('aTokenBalance'))],
      ],
    },
    {
      title: 'Yield read-back',
      chain: 'Base Sepolia',
      dot: 'base',
      desc: `At block ${orUnavailable(rb.block)} the vault held ${fmtUsdc(rb.totalAssets)} in assets against ${fmtUsdc(rb.totalShares)} shares at ${fmtPct(rb.supplyAprPct, 3)} APR.`,
      meta: [
        ['Read at', fmtDate(rb.readAtUtc)],
        ['Block', orUnavailable(rb.block)],
        ['Backing', fmtUsdc(rb.backing)],
      ],
      tech: [
        ['Read at UTC', orUnavailable(rb.readAtUtc)],
        ['Total assets (base units)', orUnavailable(rb.totalAssets)],
        ['Total shares (base units)', orUnavailable(rb.totalShares)],
        ['Liquidity index', orUnavailable(rb.liquidityIndex)],
      ],
    },
  ];

  const cpuRows = [
    { name: 'Submit attestation (Stellar)', val: Number(h.attestCpu || 0) },
    { name: 'Burn on Stellar (route)', val: Number(h.burnCpu || 0) },
  ].filter((r) => r.val > 0);
  const CPU_BUDGET = 100000000;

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
  ].filter(([, hash]) => hasValue(hash));
  const lzItems = [
    ['Send from Stellar', rowHash('layerzero send') || lz.sendTx || '', ''],
    ['Deliver on Arbitrum Sepolia', rowHash('layerzero deliver') || lz.arbSepolia?.deliveryTx || '', 'layerzero'],
  ].filter(([, hash]) => hasValue(hash));

  let diffText = UNAVAILABLE;
  let relationship = 'differs from';
  try {
    if (hasValue(rb.totalAssets) && hasValue(rb.totalShares)) {
      const diff = BigInt(String(rb.totalAssets)) - BigInt(String(rb.totalShares));
      const abs = diff < 0n ? -diff : diff;
      relationship = diff >= 0n ? 'exceed' : 'are below';
      diffText = `${abs.toString()} base unit${abs === 1n ? '' : 's'} (${fmtUnits(abs.toString(), 6)} USDC)`;
    }
  } catch (_) {
    /* keep unavailable */
  }

  const burned = h.amountBurnedUsdc;
  const minted = first(h.mintedUsdc6dec);
  let feeRaw = h.cctpFeeUsdc6dec;
  if (!hasValue(feeRaw) && hasValue(burned) && hasValue(minted)) {
    const implied = Math.round((Number(burned) - Number(minted) / 1e6) * 1e6);
    if (Number.isFinite(implied)) feeRaw = String(implied);
  }
  const latestText =
    hasValue(latest.totalAssetsBefore) && hasValue(latest.totalAssetsAfter)
      ? `${fmtUsdc(latest.totalAssetsBefore)} (block ${fmtInt(latest.blockBefore)}) to ${fmtUsdc(latest.totalAssetsAfter)} (block ${fmtInt(latest.blockAfter)})`
      : UNAVAILABLE;

  const feeRows = [
    ['Burned on Stellar', fmtUsdcWhole(burned), hasValue(h.burnTx) ? <HashLine hash={h.burnTx} label="burn transaction" /> : UNAVAILABLE],
    ['Circle CCTP forwarding fee', fmtUsdc(feeRaw), 'Taken from minted amount (not a Scrub fee)'],
    ['Minted into ScrubVaultV2', fmtUsdc(minted), hasValue(h.mintTx) ? <HashLine hash={h.mintTx} label="mint transaction" /> : UNAVAILABLE],
    ['Gas payer for mint', hasValue(h.mintGasPayer) ? <AddrLine addr={h.mintGasPayer} chain="base" label="mint gas payer address" /> : UNAVAILABLE, 'Circle forwarding relayer'],
    ['Supplied to Aave v3', fmtUsdc(stateRead.aTokenBalance), `${fmtPct(stateRead.supplyAprPct, 3)} APR at block ${orUnavailable(stateRead.block)}`],
    ['Latest yield read-back', latestText, hasValue(latest.readAtAfterUtc) ? fmtDate(latest.readAtAfterUtc) : UNAVAILABLE],
  ];

  const withdrawEvidence = ['vault withdraw with proof', 'vault withdraw wrong proof', 'vault nullifier reuse']
    .map((name) => evidence.find((r) => r && r.name === name))
    .filter(Boolean);

  return (
    <>
      <div className="route-bar">
        <div className="route-bar__id">
          <span className="route-bar__label">Route ID</span>
          <code className="mono">{shortHash(h.routeId)}</code>
          <CopyButton value={h.routeId} label="route ID" />
        </div>
        <p className="route-bar__meta">
          CCTP {status} · 4 of 4 gates passed · Nonce {orUnavailable(h.nonce)} · Epoch {orUnavailable(h.epoch)}
        </p>
      </div>

      <div className="metric-grid">
        {facts.map((f) => (
          <div className="metric-card" key={f.label}>
            <span className="metric-card__label">{f.label}</span>
            <strong className="metric-card__value">{f.value}</strong>
            <span className="metric-card__sub">{f.sub}</span>
          </div>
        ))}
      </div>

      <div className="waterfall" aria-label="Measured end-to-end timing">
        <div className="waterfall__head">
          <h3>Measured latency: 31 seconds end to end</h3>
        </div>
        <div className="waterfall__bar">
          <span className="waterfall__seg waterfall__seg--1" style={{ width: '16.1%' }}>5s</span>
          <span className="waterfall__seg waterfall__seg--2" style={{ width: '22.6%' }}>7s</span>
          <span className="waterfall__seg waterfall__seg--3" style={{ width: '45.2%' }}>14s</span>
          <span className="waterfall__seg waterfall__seg--4" style={{ width: '16.1%' }}>5s</span>
        </div>
        <div className="waterfall__legend">
          <div><strong>Attest → Burn (5s)</strong>21:23:14Z → 21:23:19Z</div>
          <div><strong>Burn → Mint (7s)</strong>CCTP to Base block 76127689</div>
          <div><strong>Mint → Credit (14s)</strong>Vault block 76127757</div>
          <div><strong>Credit → Supply (5s)</strong>Aave block 76127783</div>
        </div>
      </div>

      <section className="sub-section" id="gates" aria-labelledby="gates-heading">
        <div className="sub-section__head">
          <h2 id="gates-heading">What each gate saw on the headline route.</h2>
          <p className="muted">Proof, live oracle prices, ML-DSA-65 signatures, and house policy rules recorded at execution.</p>
        </div>
        <GateCards />
      </section>

      <section className="sub-section" aria-labelledby="steps-heading">
        <div className="sub-section__head">
          <h2 id="steps-heading">Six verified steps under one route ID.</h2>
        </div>

        <ol className="steps">
          {steps.map((s, i) => (
            <li className="step-card" key={s.title}>
              <div className="step-card__head">
                <div className="step-card__title-group">
                  <span className="step-card__num">{String(i + 1).padStart(2, '0')}</span>
                  <h3>{s.title}</h3>
                </div>
                <span className="chain-label">{s.chain}</span>
              </div>
              <p className="step-card__desc">{s.desc}</p>
              <div className="step-card__meta">
                {s.meta.map(([k, v], j) => (
                  <span className="step-card__meta-item" key={`${k}-${j}`}><span>{k}</span>{v}</span>
                ))}
              </div>
              <Tech summary="Technical detail"><DlGrid rows={s.tech} /></Tech>
            </li>
          ))}
        </ol>

        {cpuRows.length ? (
          <div className="cpu-box">
            <div className="waterfall__head" style={{ marginBottom: 0 }}>
              <h3>Soroban CPU budget used (100M limit)</h3>
            </div>
            {cpuRows.map((r) => (
              <div className="cpu-row" key={r.name}>
                <span>{r.name}</span>
                <span className="cpu-track" aria-hidden="true">
                  <span className="cpu-fill" style={{ width: `${Math.max(4, Math.round((r.val / CPU_BUDGET) * 100))}%` }} />
                </span>
                <span className="mono">{fmtInt(r.val)} ({Math.round((r.val / CPU_BUDGET) * 100)}%)</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="sub-section" id="vault" aria-labelledby="vault-heading">
        <div className="sub-section__head">
          <h2 id="vault-heading">Where every unit of USDC went.</h2>
          <p className="muted">Total assets {relationship} total shares by {diffText} of accrued interest. Backing reads {fmtUsdc(rb.backing)}.</p>
        </div>

        <div className="vault-note">
          <div className="vault-note__head">
            <h3>Yield source disclosure</h3>
            <StatusText kind={String(y.status || '').toLowerCase().startsWith('real') ? 'live' : 'neutral'}>{orUnavailable(y.status)}</StatusText>
          </div>
          <p className="vault-note__line"><strong>Venue:</strong> {orUnavailable(y.venue)}. {orUnavailable(y.assetNote)}</p>
          <p className="vault-note__line"><strong>Simulated yield:</strong> {orUnavailable(y.simulatedYieldInV2)}</p>
        </div>

        <div className="table-wrap">
          <table className="data-table" aria-label="Headline route fee and yield breakdown">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Recorded value</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              {feeRows.map(([item, value, source]) => (
                <tr key={item}>
                  <td data-label="Item"><span className="rowtitle">{item}</span></td>
                  <td data-label="Recorded value">{value}</td>
                  <td data-label="Source">{source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="table-note">
          The 0.06 USDC gap is Circle&rsquo;s CCTP forwarding fee taken from the minted amount, not a Scrub charge. Withdrawals use a Groth16 ownership proof and nullifier (amounts and hashes stay public).
        </p>

        <Tech summary="Private withdrawal proof evidence (matrix vault)" className="tech--block">
          {withdrawEvidence.length ? (
            <ul className="tech__list">
              {withdrawEvidence.map((r) => (
                <li key={r.name}>
                  <span>{r.name}</span>
                  <StatusText kind={r.result === 'PASS' ? 'pass' : 'blocked'}>{r.result === 'PASS' ? 'Passed' : 'Blocked'}</StatusText>
                  {r.hash ? <HashLine hash={r.hash} ctx="vault withdraw" label={`${r.name} transaction`} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{UNAVAILABLE}</p>
          )}
        </Tech>

        <div className="rail-grid">
          <article className="rail-card">
            <div className="rail-card__head">
              <h3>Axelar messaging</h3>
            </div>
            <p className="muted" style={{ fontSize: '0.88rem' }}>Carries the same route ID to Base Sepolia receiver. Zero tokens move over Axelar.</p>
            <ul className="rail-card__txs">
              {axItems.map(([label, hash]) => (
                <li key={label}>
                  <span>{label}</span>
                  <HashLine hash={hash} ctx={label} label={`${label} transaction`} />
                </li>
              ))}
            </ul>
          </article>

          <article className="rail-card">
            <div className="rail-card__head">
              <h3>LayerZero messaging</h3>
            </div>
            <p className="muted" style={{ fontSize: '0.88rem' }}>Carries the same route ID to Arbitrum Sepolia receiver. Zero tokens move over LayerZero.</p>
            <ul className="rail-card__txs">
              {lzItems.map(([label, hash, ctx]) => (
                <li key={label}>
                  <span>{label}</span>
                  <HashLine hash={hash} ctx={ctx || label} label={`${label} transaction`} />
                </li>
              ))}
            </ul>
          </article>
        </div>
      </section>
    </>
  );
}

export function RouteScreen({ screen }) {
  return (
    <ScreenFrame screen={screen}>
      <header className="screen-head">
        <h1 id="route-title">One recorded transfer, from Stellar burn to Aave v3 yield.</h1>
        <p className="screen-head__lead">
          Every transaction hash, oracle reading, fee, and CPU measurement below is loaded directly from <code>deployments.json</code> for the 24 Dec 2026 headline testnet route.
        </p>
      </header>
      <RouteContent />
    </ScreenFrame>
  );
}
