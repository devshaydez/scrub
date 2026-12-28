import { useData } from '../lib/context.jsx';
import { headline, pegLive } from '../lib/derive.js';
import { UNAVAILABLE, hasValue, orUnavailable, fmtInt, fmtPeg, fmtUsd1e7 } from '../lib/format.js';
import { AddrLine, EmptyState, ErrorState, HashLine, Loading, PlainCode, StatusLabel, StatusText, Tech } from './ui.jsx';

function GateCard({ id, num, title, desc, status, evidence, techSummary, techBody }) {
  return (
    <article className="gate-card" id={id}>
      <div className="gate-card__top">
        <span className="gate-card__num">{num}</span>
        <StatusLabel value={status} recorded />
      </div>
      <h3 className="gate-card__title">{title}</h3>
      <p className="gate-card__desc">{desc}</p>
      <div className="gate-evidence">{evidence}</div>
      <Tech summary={techSummary}>{techBody}</Tech>
    </article>
  );
}

export function GateCards() {
  const { loading, errorDetail, retry, data, attacks, evidence } = useData();
  if (loading) return <div className="gate-grid"><Loading>Loading the five gates…</Loading></div>;
  if (errorDetail) return <div className="gate-grid"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  const h = headline(data);
  const { pg, live } = pegLive(data);
  const g = data?.gates || {};
  if (!Object.keys(g).length) {
    return <div className="gate-grid"><EmptyState>No gate records are present in deployments.json.</EmptyState></div>;
  }

  const evidenceHashFor = (name) => {
    const row = evidence.find((r) => r && r.name === name);
    return row && row.hash ? row.hash : '';
  };

  const pegReadings = Array.isArray(live.peg_readings) ? live.peg_readings : [];
  const btcReadings = Array.isArray(live.readings) ? live.readings : [];

  const priceList = (
    <>
      <ul className="gate-evidence__readings">
        <li>
          <span className="reading__pair">USDC/USD</span>
          {pegReadings.length ? pegReadings.map((r, i) => (
            <span className="reading" key={`peg-${i}`}>
              <code className="mono">{fmtPeg(r.price)}</code> {r.source}{' '}
              <StatusText kind={r.agrees === false || r.fresh === false ? 'blocked' : 'pass'}>
                {r.fresh === false ? 'Stale' : r.agrees === false ? 'Out of band' : 'In band'}
              </StatusText>
            </span>
          )) : <span className="muted">{UNAVAILABLE}</span>}
        </li>
        <li>
          <span className="reading__pair">BTC/USD</span>
          {btcReadings.length ? btcReadings.map((r, i) => (
            <span className="reading" key={`btc-${i}`}>
              <code className="mono">{fmtUsd1e7(r.price)}</code> {r.source}{' '}
              <StatusText kind={r.agrees === false ? 'blocked' : 'pass'}>{r.agrees === false ? 'Disagrees' : 'Agrees'}</StatusText>
            </span>
          )) : <span className="muted">{UNAVAILABLE}</span>}
        </li>
      </ul>
      <p className="gate-evidence__foot">
        {hasValue(live.agree_count)
          ? `${live.agree_count} of ${btcReadings.length || 3} BTC/USD feeds agreed at attest (rule: at least 2 of 3) · ${live.fresh_count ?? '?'} fresh`
          : 'Live read: ' + UNAVAILABLE}
      </p>
    </>
  );

  const sigBlocked = [
    { name: 'only one attestor signature', label: 'Only one attestor signature' },
    { name: 'duplicate attestor signer', label: 'Duplicate attestor signer' },
    { name: 'flipped treasurer signature', label: 'Flipped treasurer signature' },
    { name: 'unregistered attestor signer', label: 'Unregistered attestor signer' },
  ]
    .map((x) => {
      const a = attacks.find((t) => t.name === x.name);
      const hash = evidenceHashFor(x.name);
      return a || hash ? { label: x.label, hash, ctx: x.name, name: x.name } : null;
    })
    .filter(Boolean);

  const ruleBlocked = attacks
    .filter((a) => a.gate === 'Rules')
    .map((a) => {
      const code = (a.gateRaw.match(/#\d+/) || [''])[0];
      return {
        label: `${a.name}${code ? ' (' + code + ')' : ''}`,
        hash: a.hash || evidenceHashFor(a.name),
        ctx: a.name,
        name: a.name,
      };
    });

  const proofAttack = attacks.find((a) => a.name === 'reserves below liabilities');
  const reportHash = hasValue(h.reportCommitment)
    ? <HashLine hash={h.reportCommitment} label="report commitment" explorer={false} />
    : <span className="muted">{UNAVAILABLE}</span>;

  const sigEvidence = sigBlocked.length ? (
    <ul className="gate-evidence__blocked">
      {sigBlocked.map((b) => (
        <li key={b.name}>
          <span>{b.label}</span>
          <StatusText kind="blocked">Blocked</StatusText>{' '}
          {b.hash ? <HashLine hash={b.hash} ctx={b.label} label={b.label + ' transaction'} /> : null}
        </li>
      ))}
    </ul>
  ) : (
    <p className="gate-evidence__note">Signature attack rows: {UNAVAILABLE}</p>
  );

  const ruleEvidence = ruleBlocked.length ? (
    <ul className="gate-evidence__blocked">
      {ruleBlocked.map((b) => (
        <li key={b.name}>
          <span>{b.label}</span>
          <StatusText kind="blocked">Blocked</StatusText>{' '}
          {b.hash ? <HashLine hash={b.hash} ctx={b.label} label={b.name + ' transaction'} /> : null}
        </li>
      ))}
    </ul>
  ) : (
    <p className="gate-evidence__note">Policy attack rows: {UNAVAILABLE}</p>
  );

  return (
    <div className="gate-grid" id="gate-grid">
      <GateCard
        id="gate-proof"
        num="Gate 1 of 5 · step 2"
        title="Proof"
        desc="A cryptographic proof shows the reserves cover what the fund owes for that exact report, without revealing balances."
        status={g.zkReservesProof}
        evidence={
          <>
            <p className="gate-evidence__line"><span>Report</span>{reportHash}</p>
            <p className="gate-evidence__line"><span>Attestation tx</span><HashLine hash={h.attestTx} label="attestation transaction" /></p>
            <p className="gate-evidence__note">
              {proofAttack
                ? 'A report with reserves below liabilities was refused at proving time, before any transaction could exist.'
                : 'Attack records: ' + UNAVAILABLE}
            </p>
          </>
        }
        techSummary="Technical detail: how the reserves proof works"
        techBody={
          <p>
            On-chain proof is Groth16 over BN254, verified with Soroban host functions. The proof is bound to the signed report’s Poseidon commitment, so a proof generated for a different report fails with CommitmentMismatch #3. Report epochs must strictly increase (EpochReplay #24), so an expired attestation cannot be refreshed by replaying an old report, and the signed minimum reserve ratio has an on-chain floor of 10000 bps (ReserveRatioTooLow #25). Only the statements “reserves cover liabilities” and the report commitment are revealed; individual balances stay private. G1 and IC points are checked on-chain; G2 validation is whatever the Soroban pairing host function enforces. Recorded status in <code>deployments.json</code>: <code>{orUnavailable(g.zkReservesProof)}</code>.
          </p>
        }
      />
      <GateCard
        id="gate-prices"
        num="Gate 2 of 5 · step 3"
        title="Prices"
        desc="USDC is worth $1 on two independent feeds, and the BTC valuation must be agreed by at least two of three feeds, read inside the same transaction."
        status={g.usdcPegGate || g.oracleQuorum}
        evidence={priceList}
        techSummary="Technical detail: price feeds, quorum and the peg band"
        techBody={
          <p>
            USDC/USD must sit inside <code>{orUnavailable(pg.band)}</code> on two independent feeds ({((pg.readers || []).join(', ')) || UNAVAILABLE}) or the route fails closed with <code>{orUnavailable(pg.error)}</code>. Maximum reading age is {hasValue(pg.pegMaxStalenessSecs) ? fmtInt(pg.pegMaxStalenessSecs) + ' seconds' : UNAVAILABLE}. BTC/USD needs at least two of three fresh feeds to agree with the signed valuation inside the quorum deviation (the headline route recorded 3 of 3 agreeing at attest); fewer than two agreeing fails with QuorumFailed #4 and old readings with StaleOracle #5. PythReader is unverified ({orUnavailable(data.gates?.pythReader)}). DIA and Band are unavailable. Chainlink: {orUnavailable(pg.chainlink)}.
          </p>
        }
      />
      <GateCard
        id="gate-reserve-check"
        num="Gate 3 of 5 · step 3"
        title="Reserve check"
        desc="The router reads the reserve account balance at route time, prices it by the fresh USDC/USD peg readings, and blocks unless it covers the proved total cap at the signed minimum ratio."
        status={g.reserveCheck}
        evidence={
          <>
            <p className="gate-evidence__line"><span>Reserve token</span><code className="mono">{orUnavailable(data.reserveCheck?.assetCode)}</code></p>
            <p className="gate-evidence__line"><span>Blocked shortfall</span>{data.reserveCheck?.evidence?.blockedTx ? <HashLine hash={data.reserveCheck.evidence.blockedTx} label="reserve shortfall blocked transaction" /> : <span className="muted">{UNAVAILABLE}</span>}</p>
            <p className="gate-evidence__note">Reserves moved after attestation block the route with ReserveShortfall #34.</p>
          </>
        }
        techSummary="Technical detail: on-chain reserve check and its limit"
        techBody={
          <p>
            The check proves a balance at route time, not ownership or that the funds are unborrowed. On testnet the reserve is externally issued Circle USDC (20 USDC in the reserve account), priced by the fresh USDC/USD peg readings, not a token Scrub mints. Recorded status: <code>{orUnavailable(g.reserveCheck)}</code>.
          </p>
        }
      />
      <GateCard
        id="gate-signatures"
        num="Gate 4 of 5 · steps 1 and 4"
        title="Signatures"
        desc="At least two of three attestors sign the reserves report, and the treasurer signs the exact amount, destination and expiry."
        status={g.mlDsaAuthorization}
        evidence={
          <>
            <p className="gate-evidence__line"><span>Attestation tx</span><HashLine hash={h.attestTx} label="attestation transaction" /></p>
            <p className="gate-evidence__line"><span>Route nonce</span><code className="mono">{orUnavailable(h.nonce)}</code></p>
            {sigEvidence}
          </>
        }
        techSummary="Technical detail: post-quantum signatures and trust assumptions"
        techBody={
          <p>
            Signatures are ML-DSA-65, verified through Stellar’s native CAP-87 host function. The treasurer signature covers amount, destination, vault, nonce, expiry and rail choice; the attestor signatures bind <code>min_ratio_bps</code> and the report epoch. A bad signature traps the host verifier (no numbered contract error). Distinct attestors are admin-registered with a possession proof at registration, so distinctness is still an admin-trust assumption. Recorded status: <code>{orUnavailable(g.mlDsaAuthorization)}</code>.
          </p>
        }
      />
      <GateCard
        id="gate-rules"
        num="Gate 5 of 5 · step 5"
        title="Rules"
        desc="House rules are enforced by the contract: a spending cap, approved destinations and vaults only, no replay or expiry, and an emergency stop."
        status={g.policyCircuitBreaker}
        evidence={ruleEvidence}
        techSummary="Technical detail: the policy circuit breaker"
        techBody={
          <p>
            Policy is checked on Stellar before the burn: spending cap (PolicyLimit #8), destination allowlist (DestinationNotAllowed #13), vault allowlist (VaultNotAllowed #14), single-use route nonce (NonceUsed #6), route expiry (Expired #7), rail allowlist (RailNotAllowed #22) and an emergency pause (Paused #9). No instant or single-key withdraw: USDC leaves through a gated route, or timelocked recovery (admin proposes, 48-hour delay, admin plus treasurer signature executes, admin can cancel). Quorum limit changes are bounded on-chain (LimitOutOfBounds #23) and emit events, and loosening changes are timelocked 48h with guardian veto; admin is a 2-of-2 multisig, though one operator holds the keys on testnet. Contracts self-extend TTL on use, but an idle contract still needs a keepalive before its TTL lapses. Recorded status: <code>{orUnavailable(g.policyCircuitBreaker)}</code>.
          </p>
        }
      />
    </div>
  );
}
