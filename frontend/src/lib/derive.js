import { UNAVAILABLE, hasValue, orUnavailable, first, fmtUsdc, fmtPct, clean } from './format.js';

export const VERIFY_COMMAND =
  'git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify';

export const ATTACK_GATE = {
  'reserves below liabilities': 'Proof',
  'proof bound to a different report': 'Proof',
  'valuation no oracle agrees with': 'Prices',
  'stale oracle readings': 'Prices',
  'USDC peg broken': 'Prices',
  'flipped treasurer signature': 'Signatures',
  'only one attestor signature': 'Signatures',
  'duplicate attestor signer': 'Signatures',
  'replayed route nonce': 'Rules',
  'expired route authorization': 'Rules',
  'amount over policy cap': 'Rules',
  'route while paused': 'Rules',
  'destination not allowlisted': 'Rules',
  'vault not allowlisted': 'Rules',
  'non-production rail': 'Rules',
  'replayed attestation epoch': 'Proof',
  'reserve ratio below floor': 'Proof',
};

export const ATTACK_PLAIN = {
  'reserves below liabilities': 'Reserves did not cover what the fund owes, so the reserves proof could not be generated.',
  'proof bound to a different report': 'The proof was for a different reserves report than the one signed.',
  'valuation no oracle agrees with': 'The price feeds did not agree on a value, so no valuation passed.',
  'stale oracle readings': 'A price reading was older than allowed.',
  'flipped treasurer signature': 'One bit in the treasurer signature was changed, and the signature check refused it.',
  'replayed route nonce': 'This exact transfer had already been used once.',
  'expired route authorization': 'The treasurer authorization had passed its expiry time.',
  'amount over policy cap': 'The amount was over the house spending cap.',
  'route while paused': 'The emergency stop was on.',
  'USDC peg broken': 'USDC was outside its $0.99 to $1.01 band.',
  'only one attestor signature': 'Only one attestor signed; the rule requires at least two of three.',
  'destination not allowlisted': 'The destination was not on the approved list.',
  'vault not allowlisted': 'The vault was not on the approved list.',
  'duplicate attestor signer': 'The same attestor signed twice; signers must be distinct.',
  'non-production rail': 'That rail is not a production rail. Only Circle CCTP (rail 0) settles USDC.',
  'replayed attestation epoch': 'An old reserves report was submitted again. Epochs must strictly increase, so an expired attestation cannot be refreshed by replaying it.',
  'reserve ratio below floor': 'The signed minimum reserve ratio was below 100 percent coverage. The contract enforces the floor even when signatures and proof are valid.',
};

export function headline(d) {
  return (d && d.headlineRoute) || {};
}

export function pegLive(d) {
  const pg = (d && d.pegGate) || {};
  const live = first(d?.headlineRoute?.oraclePricesAtAttest?.quorum) || first(pg.liveRead) || first(d?.oracles?.pegGate?.liveRead) || {};
  return { pg, live };
}

export function readBack(d) {
  const stateRead = d?.headlineRoute?.stateFinal || d?.yield?.stateAfterSupply || {};
  const latest = d?.yield?.readBack || d?.headlineRoute?.yieldReadBack || d?.yieldReadBack || {};
  if (!hasValue(latest.totalAssetsAfter)) return stateRead;
  return {
    ...stateRead,
    totalAssets: latest.totalAssetsAfter,
    readAtUtc: latest.readAtAfterUtc || stateRead.readAtUtc,
    block: latest.blockAfter ?? stateRead.block,
    latestRead: latest,
  };
}

export function attackList(d) {
  const list = [];
  (d?.attacks || []).forEach((a) => {
    if (!a || !hasValue(a.name)) return;
    list.push({
      name: a.name,
      gateRaw: a.gate || UNAVAILABLE,
      detail: a.detail || '',
      expected: a.expected || '',
      result: a.result || 'BLOCKED',
      gate: ATTACK_GATE[a.name] || 'Rules',
      plain: ATTACK_PLAIN[a.name] || 'The transfer was refused before any money moved.',
      hash: '',
    });
  });
  const dup = (d?.evidenceMatrix?.rows || []).find((r) => r && r.name === 'duplicate attestor signer');
  if (dup && !list.some((a) => a.name === 'duplicate attestor signer')) {
    list.push({
      name: dup.name,
      gateRaw: 'attestor threshold (DuplicateSigner #21)',
      detail: dup.detail || '',
      expected: '',
      result: dup.result || 'BLOCKED',
      gate: 'Signatures',
      plain: ATTACK_PLAIN['duplicate attestor signer'],
      hash: dup.hash || '',
    });
  }
  const reserve = (d?.evidenceMatrix?.rows || []).find((r) => r && r.name === 'reserve shortfall');
  if (reserve && !list.some((a) => a.name === 'reserve shortfall')) {
    list.push({
      name: 'reserves moved after attestation',
      gateRaw: 'on-chain reserve check (ReserveShortfall #34)',
      detail: reserve.detail || '',
      expected: '',
      result: reserve.result || 'BLOCKED',
      gate: 'Rules',
      plain: 'The reserve account no longer holds enough to cover the attested cap, so the route is refused.',
      hash: reserve.hash || '',
    });
  }
  const evRows = d?.evidenceMatrix?.rows || [];
  list.forEach((a) => {
    if (a.hash) return;
    const row = evRows.find((r) => r && r.name === a.name);
    if (row && row.hash) a.hash = row.hash;
  });
  return list;
}

export function policyBlockedCount(attacks) {
  return attacks.filter((a) => a.gate === 'Rules').length;
}

export function statusKind(v) {
  const s = String(v ?? '').toLowerCase();
  if (!s) return { text: UNAVAILABLE, kind: 'off' };
  if (s.startsWith('real')) return { text: 'Real · testnet', kind: 'live' };
  if (s.startsWith('unverified')) return { text: 'Unverified', kind: 'warn' };
  if (s.startsWith('unavailable')) return { text: 'Unavailable', kind: 'off' };
  return { text: 'Recorded', kind: 'neutral' };
}

export function gateRecordedKind(v) {
  const s = String(v ?? '').toLowerCase();
  if (s.startsWith('real')) return { text: 'Passed on the recorded route', kind: 'pass' };
  return statusKind(v);
}

export function extraBlockedEvidence(attacks, evidence) {
  const attackNames = new Set(attacks.map((a) => a.name));
  attackNames.add('duplicate attestor signer');
  return evidence.filter((r) => r && r.result === 'BLOCKED' && !attackNames.has(r.name));
}

export function evidenceHashFor(evidence, name) {
  const row = evidence.find((r) => r && r.name === name);
  return row && row.hash ? row.hash : '';
}

export function filterEvidence(evidence, filter, query) {
  const f = filter;
  const q = clean(query).toLowerCase();
  return evidence.filter((r) => {
    if (!r) return false;
    if (f !== 'all' && r.result !== f) return false;
    if (!q) return true;
    return `${r.name || ''} ${r.detail || ''}`.toLowerCase().includes(q);
  });
}

export function routeRequestJson(form) {
  const amount = Number(form.amount);
  const stroops = Number.isFinite(amount) ? Math.round(amount * 1e7) : 0;
  const vaultHex = String(form.vault || '').replace(/^0x/i, '').toLowerCase().padStart(64, '0').slice(-64);
  const minutes = Math.max(1, Number(form.expiry) || 30);
  const expiry = Math.floor(Date.now() / 1000) + minutes * 60;
  return {
    amount: stroops,
    dest_domain: Number(form.dest) || 6,
    vault: '0x' + vaultHex,
    nonce: Number(form.nonce) || 0,
    expiry,
    rail: Number(form.rail) || 0,
  };
}

export function consoleGates(form, d) {
  const checked = (name) => Boolean(form[name]);
  const amount = Number(form.amount);
  const vault = form.vault;
  const expiry = form.expiry;
  const rail = Number(form.rail ?? 0);
  const stroops = Number.isFinite(amount) ? Math.round(amount * 1e7) : 0;

  const proof = [];
  if (checked('proofMismatch')) proof.push({ plain: 'The proof is for a different reserves report than the signed one.', code: 'CommitmentMismatch #3' });
  if (checked('reservesBelow')) proof.push({ plain: 'Reserves do not cover liabilities, so the proof cannot be generated.', code: 'No transaction can exist' });

  const prices = [];
  if (checked('pegBroken')) prices.push({ plain: 'USDC is outside the $0.99 to $1.01 band.', code: 'PegBroken #19' });
  if (checked('stale')) prices.push({ plain: 'A price reading is older than allowed.', code: 'StaleOracle #5' });
  if (checked('disagree')) prices.push({ plain: 'The price feeds disagree on the valuation.', code: 'QuorumFailed #4' });

  const signatures = [];
  if (checked('badSig')) signatures.push({ plain: 'The treasurer signature does not verify.', code: 'Host verifier trap · no code by design' });
  if (checked('oneAttestor')) signatures.push({ plain: 'Only one attestor signed; the rule needs two of three.', code: 'ThresholdNotMet #20' });
  if (checked('duplicate')) signatures.push({ plain: 'The same attestor signed twice.', code: 'DuplicateSigner #21' });

  const rules = [];
  // Router cap: max_route_amount = 1,000,000,000 base units, set at deploy in
  // scripts/deploy.mjs. Stellar USDC has 7 decimals (recorded route: 1 USDC
  // burned = 10,000,000 base units), so the cap is 100 USDC per route.
  if (!(amount > 0) || stroops > 1_000_000_000 || checked('overCap')) rules.push({ plain: 'Amount is over the treasury policy cap (max 100 USDC per route).', code: 'PolicyLimit #8' });
  else if (stroops % 10 !== 0) rules.push({ plain: 'The amount has a sub-1e-6 remainder that CCTP cannot carry.', code: 'InvalidAmount #12' });
  if (vault === 'unlisted') rules.push({ plain: 'The vault is not on the approved list.', code: 'VaultNotAllowed #14' });
  if (expiry === 'expired') rules.push({ plain: 'The treasurer authorization has expired.', code: 'Expired #7' });
  if (checked('nonceUsed')) rules.push({ plain: 'This route nonce was already used.', code: 'NonceUsed #6' });
  if (checked('paused')) rules.push({ plain: 'The emergency stop is on.', code: 'Paused #9' });
  if (rail !== 0) rules.push({ plain: 'Only Circle CCTP (rail 0) settles USDC. Other rails are disallowed.', code: 'RailNotAllowed #22' });

  return [
    { key: 'proof', name: 'Proof', fullName: 'ZK Reserves Proof', step: 'step 2', attackMatch: checked('reservesBelow') ? 'reserves below liabilities' : checked('proofMismatch') ? 'proof bound to a different report' : '', items: proof, recorded: d?.gates?.zkReservesProof },
    { key: 'prices', name: 'Prices', fullName: 'USDC Peg & NAV Quorum', step: 'step 3', attackMatch: checked('pegBroken') ? 'USDC peg broken' : checked('stale') ? 'stale oracle readings' : checked('disagree') ? 'valuation no oracle agrees with' : '', items: prices, recorded: d?.gates?.usdcPegGate || d?.gates?.oracleQuorum },
    { key: 'signatures', name: 'Signatures', fullName: 'ML-DSA-65 Authorization', step: 'steps 1 and 4', attackMatch: checked('badSig') ? 'flipped treasurer signature' : checked('oneAttestor') ? 'only one attestor signature' : checked('duplicate') ? 'duplicate attestor signer' : '', items: signatures, recorded: d?.gates?.mlDsaAuthorization },
    { key: 'rules', name: 'Rules', fullName: 'Policy & Circuit Breaker', step: 'step 5', attackMatch: checked('overCap') ? 'amount over policy cap' : rail !== 0 ? 'non-production rail' : vault === 'unlisted' ? 'vault not allowlisted' : expiry === 'expired' ? 'expired route authorization' : checked('nonceUsed') ? 'replayed route nonce' : checked('paused') ? 'route while paused' : '', items: rules, recorded: d?.gates?.policyCircuitBreaker },
  ];
}

export function buildAuditPacket(d) {
  const h = headline(d);
  const burned = Number(h.amountBurnedUsdc);
  const minted = Number(h.mintedUsdc6dec) / 1e6;
  return {
    generatedFrom: 'deployments.json',
    network: d.network,
    routeId: hasValue(h.routeId) ? '0x' + String(h.routeId).replace(/^0x/, '') : UNAVAILABLE,
    amountBurnedUsdc: hasValue(h.amountBurnedUsdc) ? h.amountBurnedUsdc : UNAVAILABLE,
    mintedUsdc: Number.isFinite(minted) ? minted : UNAVAILABLE,
    cctpFeeUsdc: Number.isFinite(burned) && Number.isFinite(minted) ? Math.round((burned - minted) * 1e6) / 1e6 : UNAVAILABLE,
    irisStatus: orUnavailable(h.irisStatus),
    vault: orUnavailable(h.vault),
    contracts: d.contracts || {},
    steps: {
      attest: orUnavailable(h.attestTx),
      burn: orUnavailable(h.burnTx),
      mint: orUnavailable(h.mintTx),
      credit: orUnavailable(h.creditTx),
      supply: orUnavailable(h.supplyTx),
    },
    vaultFinal: h.stateFinal || {},
    attacks: d.attacks || [],
    tests: d.tests || {},
    verifierCommand: 'node cli/bin/scrub.js verify',
    limits: 'Proven on public testnets. Internal security work evidenced; external audit and multi-party ceremony are the mainnet gates.',
  };
}

export function packetCsv(p) {
  const rows = [
    ['field', 'value'],
    ['routeId', p.routeId],
    ['burnedUsdc', p.amountBurnedUsdc],
    ['mintedUsdc', p.mintedUsdc],
    ['cctpFeeUsdc', p.cctpFeeUsdc],
    ['irisStatus', p.irisStatus],
    ...Object.entries(p.steps).map(([k, v]) => [`step.${k}`, v]),
    ['verifierCommand', p.verifierCommand],
  ];
  return rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
}

export function feeRows(d) {
  const h = headline(d);
  const stateRead = h.stateFinal || d?.yield?.stateAfterSupply || {};
  const rb = readBack(d);
  const latest = rb.latestRead || {};
  const burned = h.amountBurnedUsdc;
  const minted = first(h.mintedUsdc6dec);
  let feeRaw = h.cctpFeeUsdc6dec;
  if (!hasValue(feeRaw) && hasValue(burned) && hasValue(minted)) {
    const implied = Math.round((Number(burned) - Number(minted) / 1e6) * 1e6);
    if (Number.isFinite(implied)) feeRaw = String(implied);
  }
  const latestText =
    hasValue(latest.totalAssetsBefore) && hasValue(latest.totalAssetsAfter)
      ? `${fmtUsdc(latest.totalAssetsBefore)} at block ${fmtIntOrUnavailable(latest.blockBefore)} to ${fmtUsdc(latest.totalAssetsAfter)} at block ${fmtIntOrUnavailable(latest.blockAfter)}`
      : UNAVAILABLE;
  return { stateRead, latest, feeRaw, minted, latestText };
}

function fmtIntOrUnavailable(n) {
  if (!hasValue(n) || !Number.isFinite(Number(n))) return UNAVAILABLE;
  return Number(n).toLocaleString('en-US');
}

export { fmtPct };
