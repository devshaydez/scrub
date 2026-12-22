import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { AddrLine, Badge, DlGrid, EmptyState, ErrorState, HashLine, Loading, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline, readBack } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable, first, fmtUsdc, fmtUsdcWhole, fmtPct, fmtInt, fmtDate, fmtUnits } from '../lib/format.js';

function VaultBody() {
  const { loading, errorDetail, retry, data, evidence } = useData();
  if (loading) return <div className="metric-grid metric-grid--four"><p className="loading">Loading vault read-back…</p></div>;
  if (errorDetail) return <div className="metric-grid metric-grid--four"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  if (!data) return null;

  const y = data.yield || {};
  const h = headline(data);
  const stateRead = h.stateFinal || y.stateAfterSupply || {};
  const rb = readBack(data);
  const latest = rb.latestRead || {};
  const readBlock = rb.block ?? stateRead.block;
  const readAt = rb.readAtUtc || stateRead.readAtUtc;
  const hasAny = rb && Object.keys(rb).length && (hasValue(rb.totalAssets) || hasValue(rb.totalShares));

  if (!hasAny) {
    return (
      <>
        <p className="section__lead">Vault read-back is {UNAVAILABLE} in deployments.json.</p>
        <div className="metric-grid metric-grid--four"><EmptyState>No vault read-back is recorded in deployments.json yet.</EmptyState></div>
        <div className="vault-plain"><p className="vault-accrual">Interest accrual: {UNAVAILABLE}.</p></div>
        <div className="fee-block"><EmptyState>No fee breakdown is recorded in deployments.json yet.</EmptyState></div>
        <Tech summary="Technical detail: private withdrawals and the Aave market" className="tech--block"><p className="muted">{UNAVAILABLE}.</p></Tech>
      </>
    );
  }

  const lead = `The Base vault holds ${fmtUsdc(rb.totalAssets)} in assets against ${fmtUsdc(rb.totalShares)} shares. ${fmtUsdc(rb.aavePrincipal)} is supplied to Aave v3 and ${fmtUsdc(rb.liquidUsdc)} stays liquid. Latest read at block ${orUnavailable(readBlock)} on ${fmtDate(readAt)}.`;

  const metrics = [
    { label: 'Total assets in vault', value: fmtUsdc(rb.totalAssets), sub: `${fmtInt(rb.totalShares)} shares from the state read at block ${orUnavailable(stateRead.block)}` },
    { label: 'Supplied to Aave v3', value: fmtUsdc(rb.aavePrincipal), sub: `aToken balance ${fmtUsdc(rb.aTokenBalance)}` },
    { label: 'Liquid buffer', value: fmtUsdc(rb.liquidUsdc), sub: 'kept in the vault for withdrawals' },
    { label: 'Supply APR', value: fmtPct(rb.supplyAprPct, 3), sub: `Aave v3 legacy market, recorded at block ${orUnavailable(stateRead.block)}` },
  ];

  let diffText = UNAVAILABLE;
  let relationship = 'differs from';
  try {
    if (hasValue(rb.totalAssets) && hasValue(rb.totalShares)) {
      const diff = BigInt(String(rb.totalAssets)) - BigInt(String(rb.totalShares));
      const abs = diff < 0n ? -diff : diff;
      const unit = abs === 1n ? 'base unit' : 'base units';
      relationship = diff >= 0n ? 'exceed' : 'are below';
      diffText = `${abs.toString()} ${unit} (${fmtUnits(abs.toString(), 6)} USDC)`;
    }
  } catch (_) { /* stays unavailable */ }
  const yieldText = hasValue(latest.totalAssetsBefore) && hasValue(latest.totalAssetsAfter)
    ? ` The yield read-back took total assets from ${fmtUsdc(latest.totalAssetsBefore)} at block ${fmtInt(latest.blockBefore)} to ${fmtUsdc(latest.totalAssetsAfter)} at block ${fmtInt(latest.blockAfter)} (${fmtDate(latest.readAtAfterUtc)}).`
    : '';
  const accrual = `Shares record what depositors own; interest raises assets above shares. On this read, total assets ${relationship} total shares by ${diffText} of accrued interest.${yieldText} Backing reads ${fmtUsdc(rb.backing)} and the liquidity index is ${orUnavailable(rb.liquidityIndex)}.`;

  const burned = h.amountBurnedUsdc;
  const minted = first(h.mintedUsdc6dec);
  let feeRaw = h.cctpFeeUsdc6dec;
  if (!hasValue(feeRaw) && hasValue(burned) && hasValue(minted)) {
    const implied = Math.round((Number(burned) - Number(minted) / 1e6) * 1e6);
    if (Number.isFinite(implied)) feeRaw = String(implied);
  }
  const latestText = hasValue(latest.totalAssetsBefore) && hasValue(latest.totalAssetsAfter)
    ? `${fmtUsdc(latest.totalAssetsBefore)} at block ${fmtInt(latest.blockBefore)} to ${fmtUsdc(latest.totalAssetsAfter)} at block ${fmtInt(latest.blockAfter)}`
    : UNAVAILABLE;
  const rows = [
    ['Burned on Stellar', fmtUsdcWhole(burned), hasValue(h.burnTx) ? <HashLine hash={h.burnTx} label="burn transaction" /> : UNAVAILABLE],
    ['CCTP fee (burned minus minted)', fmtUsdc(feeRaw), 'From deployments.json'],
    ['Minted into the vault', fmtUsdc(minted), hasValue(h.mintTx) ? <HashLine hash={h.mintTx} label="mint transaction" /> : UNAVAILABLE],
    ['Gas payer for the mint', hasValue(h.mintGasPayer) ? <AddrLine addr={h.mintGasPayer} chain="base" label="mint gas payer address" /> : UNAVAILABLE, 'Circle forwarding relayer, from the mint transaction'],
    ['Vault liquid USDC, final state read', fmtUsdc(stateRead.liquidUsdc), `At block ${orUnavailable(stateRead.block)}`],
    ['Supplied to Aave, aToken balance', fmtUsdc(stateRead.aTokenBalance), `${fmtPct(stateRead.supplyAprPct, 3)} supply APR recorded at block ${orUnavailable(stateRead.block)}`],
    ['Latest yield read-back', latestText, hasValue(latest.readAtAfterUtc) ? fmtDate(latest.readAtAfterUtc) : UNAVAILABLE],
  ];

  const withdrawPass = evidence.find((r) => r && r.name === 'vault withdraw with proof');
  const withdrawWrong = evidence.find((r) => r && r.name === 'vault withdraw wrong proof');
  const nullifierBlock = evidence.find((r) => r && r.name === 'vault nullifier reuse');
  const evidenceList = [withdrawPass, withdrawWrong, nullifierBlock].filter(Boolean);

  return (
    <>
      <p className="section__lead">{lead}</p>

      <div className="metric-grid metric-grid--four">
        {metrics.map((m) => (
          <div className="metric" key={m.label}>
            <span className="metric__label">{m.label}</span>
            <strong className="metric__value">{m.value}</strong>
            <span className="metric__sub">{m.sub}</span>
          </div>
        ))}
      </div>

      <div className="vault-plain"><p className="vault-accrual">{accrual}</p></div>

      <div className="vault-note">
        <div className="vault-note__head">
          <h3>Where the yield comes from</h3>
          <Badge kind={String(y.status || '').toLowerCase().startsWith('real') ? 'live' : 'neutral'}>{orUnavailable(y.status)}</Badge>
        </div>
        <p className="vault-note__line"><strong>Venue.</strong> {orUnavailable(y.venue)}. {orUnavailable(y.assetNote)}</p>
        <p className="vault-note__line"><strong>Simulated yield.</strong> {orUnavailable(y.simulatedYieldInV2)}</p>
        <p className="vault-note__line"><strong>Fresh deployment.</strong> {orUnavailable(data.freshDeploy?.note)}</p>
      </div>

      <div className="fee-block" id="fees">
        <div className="fee-block__head">
          <div>
            <p className="eyebrow">Fees and yield, headline route</p>
            <h3>Where each part of the transfer went.</h3>
          </div>
          <span className="tag-note">From deployments.json</span>
        </div>
        <div className="table-wrap">
          <table className="data-table fee-table" aria-label="Fees and yield for the headline route">
            <thead><tr><th scope="col">Item</th><th scope="col">Recorded value</th><th scope="col">Source</th></tr></thead>
            <tbody>
              {rows.map(([item, value, source]) => (
                <tr key={item}>
                  <td data-label="Item"><span className="rowtitle">{item}</span></td>
                  <td data-label="Recorded value">{value}</td>
                  <td data-label="Source">{source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="table-note">Withdrawal uses a Groth16 ownership proof and a nullifier: the position commitment hides which depositor owns which position, amounts and hashes stay public, and no cooldown is recorded in <code>deployments.json</code>. Queue, time-to-settle and liquidity warnings are roadmap.</p>
      </div>

      <Tech summary="Technical detail: private withdrawals and the Aave market" className="tech--block">
        <p>The vault is a contract on Base Sepolia. It tracks <code>totalAssets</code> and <code>totalShares</code>; interest accrues in Aave and is synced on credit, so assets exceed shares by accrued interest. Withdrawals use a Groth16 position proof checked against the position verifier <code>{orUnavailable(y.positionVerifier)}</code>, and a nullifier stops the same proof being reused.</p>
        <p>Simulated yield is disabled in this vault: <code>accrueSimulatedYield</code> reverts ({orUnavailable(y.simulatedYieldInV2)}). Yield comes from Aave v3’s legacy Base Sepolia market, which lists Circle USDC (the exact CCTP token). The current official Aave Base Sepolia market lists a faucet test token that cannot take CCTP-minted USDC.</p>
        <p><strong>Fresh deployment.</strong> {orUnavailable(data.evmVaultNote)}. Vault deploy tx <HashLine hash={y.vaultV2DeployTx} label="vault deploy transaction" />. Supply tx <HashLine hash={y.supplyTx} label="Aave supply transaction" /> for {fmtUsdc(y.suppliedUsdc6dec)}.</p>
        <p><strong>Previous deployment.</strong> {orUnavailable(data.previousDeployment)}.</p>
        <p><strong>Recorded withdrawal evidence.</strong></p>
        {evidenceList.length ? (
          <ul className="tech__list">
            {evidenceList.map((r) => (
              <li key={r.name}>
                {r.name}{' '}
                <Badge kind={r.result === 'PASS' ? 'pass' : r.result === 'BLOCKED' ? 'blocked' : 'neutral'}>
                  {r.result === 'PASS' ? 'Passed' : r.result === 'BLOCKED' ? 'Blocked' : orUnavailable(r.result)}
                </Badge>{' '}
                {r.hash ? <HashLine hash={r.hash} ctx="vault withdraw" label={r.name + ' transaction'} /> : null}
              </li>
            ))}
          </ul>
        ) : <p>Recorded withdrawal evidence: {UNAVAILABLE}.</p>}
      </Tech>
    </>
  );
}

export function VaultScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Vault and yield</p>
        <h1 id="vault-title">Where the money landed, and the interest it earns.</h1>
      </header>
      <VaultBody />
    </ScreenFrame>
  );
}
