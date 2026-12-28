// Invariant property suite for the Scrub route state machine.
//
// What this is: a seeded, deterministic model of the route/recovery rules
// plus rechecks of the recorded evidence in deployments.json. It runs
// offline with node --test and no dependencies.
//
// What this is not: it does not execute the contracts. Contract
// enforcement of these same invariants lives in the router tests
// (contracts/router/tests/router_test.rs, for example
// attestation_total_cap_blocks_split_routes,
// new_epoch_revokes_old_attestation, reserve_shortfall_blocks_route and
// property_recovery_never_executes_before_delay). This suite checks that
// the rules, as modelled, cannot be sequenced into a violating state,
// and that the recorded live evidence agrees with them.
//
// Modelled invariants, asserted after every operation:
//   1. No burn unless every gate passes for that attempt.
//   2. routed_total per attestation is monotonic and never exceeds the
//      proved cap.
//   3. An old epoch never routes after a newer epoch exists.
//   4. burn = minted + fee, with fee >= 0 and minted >= 0.
//   5. Recovery never executes before its delay, and never twice.
//   6. A route nonce is single-use (extra, mirrors NonceUsed #6).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const d = JSON.parse(readFileSync(new URL('../../deployments.json', import.meta.url), 'utf8'));

// Deterministic PRNG (mulberry32). Fixed seed: every run sweeps the
// exact same cases, so a failure reproduces byte for byte.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GATES = [
  'proofValid',        // ZK reserves proof verifies, commitment matches
  'quorumOk',          // oracle quorum agrees and is fresh
  'pegOk',             // USDC/USD peg inside the band
  'treasurerSigned',   // ML-DSA-65 route authorization valid and bound
  'allowlisted',       // destination and vault allowlisted
  'notPaused',         // policy circuit breaker not paused
  'notExpired',        // authorization expiry in the future
  'withinPolicyCap',   // amount within per-route policy cap
  'reserveOk',         // reserve balance covers cap x ratio at route time
  'railAllowed',       // production rail only
];
const RECOVERY_DELAY = 172800; // 48 hours, mirrors deployments.json

function newModel() {
  return {
    now: 1_800_000_000,
    latestEpoch: 0,
    attestations: new Map(), // epoch -> { cap, routedTotal }
    usedNonces: new Set(),
    burns: [],               // { epoch, nonce, burn, minted, fee, gates }
    recoveries: new Map(),   // id -> { executeAfter, executedAt, cancelled }
    nextRecoveryId: 1,
  };
}

// One route attempt against the model. Returns true only if it burned.
function attemptRoute(m, attempt) {
  const att = m.attestations.get(attempt.epoch);
  const gates = { ...attempt.gates };
  // Structural gates the caller cannot fake in the model:
  gates.epochIsLatest = attempt.epoch === m.latestEpoch && att !== undefined;
  gates.nonceFresh = !m.usedNonces.has(attempt.nonce);
  gates.withinProvedCap = att !== undefined && attempt.amount > 0 &&
    att.routedTotal + attempt.amount <= att.cap;
  const allGates = Object.values(gates).every(Boolean);
  if (!allGates) return false;
  const fee = Math.floor((attempt.amount * attempt.feeBps) / 10000);
  const minted = attempt.amount - fee;
  m.usedNonces.add(attempt.nonce);
  att.routedTotal += attempt.amount;
  m.burns.push({ epoch: attempt.epoch, nonce: attempt.nonce, burn: attempt.amount, minted, fee, gates });
  return true;
}

function assertInvariants(m, routedBefore) {
  // 2. routed_total monotonic per attestation and within the proved cap.
  for (const [epoch, att] of m.attestations) {
    assert.ok(att.routedTotal >= (routedBefore.get(epoch) ?? 0),
      `routed_total decreased for epoch ${epoch}`);
    assert.ok(att.routedTotal <= att.cap,
      `routed_total ${att.routedTotal} exceeds proved cap ${att.cap} for epoch ${epoch}`);
    const burnedForEpoch = m.burns.filter((b) => b.epoch === epoch)
      .reduce((sum, b) => sum + b.burn, 0);
    assert.equal(att.routedTotal, burnedForEpoch,
      `routed_total disagrees with burns for epoch ${epoch}`);
  }
  for (const b of m.burns) {
    // 1. No burn unless all gates passed.
    assert.ok(Object.values(b.gates).every(Boolean), 'burn recorded with a failing gate');
    // 3. Old epoch never routes after a newer one exists: burns are only
    // recorded for the epoch that was latest, and attemptRoute enforces
    // epochIsLatest; the per-burn gate snapshot carries that proof.
    assert.equal(b.gates.epochIsLatest, true, 'burn on a non-latest epoch');
    // 4. burn = minted + fee.
    assert.equal(b.burn, b.minted + b.fee, 'burn != minted + fee');
    assert.ok(b.fee >= 0 && b.minted >= 0, 'negative fee or minted amount');
  }
  // 6. Nonces single-use.
  const nonces = m.burns.map((b) => b.nonce);
  assert.equal(new Set(nonces).size, nonces.length, 'route nonce reused');
  // 5. Recovery never before delay.
  for (const r of m.recoveries.values()) {
    if (r.executedAt !== null) {
      assert.ok(r.executedAt >= r.executeAfter, 'recovery executed before its delay');
      assert.equal(r.cancelled, false, 'cancelled recovery executed');
    }
  }
}

test('seeded route state machine sweep holds every invariant', () => {
  const rand = mulberry32(0x5c12ab);
  const SCENARIOS = 512;
  let cases = 0;
  let routeAttempts = 0;
  let burns = 0;
  let blockedAttempts = 0;
  let oldEpochAttempts = 0;
  let recoveryProposals = 0;
  let recoveryEarlyAttempts = 0;
  let recoveryExecutions = 0;

  for (let s = 0; s < SCENARIOS; s += 1) {
    const m = newModel();
    const ops = 24 + Math.floor(rand() * 24);
    for (let op = 0; op < ops; op += 1) {
      const routedBefore = new Map([...m.attestations].map(([e, a]) => [e, a.routedTotal]));
      const roll = rand();
      if (roll < 0.18 || m.latestEpoch === 0) {
        // New attestation epoch (strictly increasing, revokes older ones).
        m.latestEpoch += 1;
        m.attestations.set(m.latestEpoch, {
          cap: 1000 + Math.floor(rand() * 9000),
          routedTotal: 0,
        });
      } else if (roll < 0.72) {
        // Route attempt: mostly against the latest epoch, sometimes an
        // old one, gates mostly passing so burns actually happen.
        const useOld = m.latestEpoch > 1 && rand() < 0.25;
        const epoch = useOld ? 1 + Math.floor(rand() * (m.latestEpoch - 1)) : m.latestEpoch;
        if (useOld) oldEpochAttempts += 1;
        const gates = {};
        for (const g of GATES) gates[g] = rand() < 0.88;
        const attempt = {
          epoch,
          amount: 1 + Math.floor(rand() * 3000),
          nonce: Math.floor(rand() * 40), // small pool forces nonce reuse attempts
          feeBps: Math.floor(rand() * 900),
          gates,
        };
        routeAttempts += 1;
        const burned = attemptRoute(m, attempt);
        if (burned) {
          burns += 1;
          assert.equal(epoch, m.latestEpoch, 'old epoch burned after a newer epoch');
        } else {
          blockedAttempts += 1;
        }
      } else if (roll < 0.82) {
        const id = m.nextRecoveryId;
        m.nextRecoveryId += 1;
        m.recoveries.set(id, {
          executeAfter: m.now + RECOVERY_DELAY,
          executedAt: null,
          cancelled: false,
        });
        recoveryProposals += 1;
      } else if (roll < 0.94 && m.recoveries.size > 0) {
        // Recovery execution attempt, often before the delay.
        const ids = [...m.recoveries.keys()];
        const id = ids[Math.floor(rand() * ids.length)];
        const r = m.recoveries.get(id);
        if (r.executedAt === null && !r.cancelled) {
          if (m.now < r.executeAfter) {
            recoveryEarlyAttempts += 1;
            // Model refuses; state must not change.
          } else {
            r.executedAt = m.now;
            recoveryExecutions += 1;
          }
        }
      } else if (m.recoveries.size > 0 && rand() < 0.5) {
        const ids = [...m.recoveries.keys()];
        const r = m.recoveries.get(ids[Math.floor(rand() * ids.length)]);
        if (r.executedAt === null) r.cancelled = true;
      } else {
        m.now += Math.floor(rand() * RECOVERY_DELAY * 1.5);
      }
      cases += 1;
      assertInvariants(m, routedBefore);
    }
  }

  console.log(
    `invariant sweep: scenarios=${SCENARIOS} cases=${cases} routeAttempts=${routeAttempts} ` +
    `burns=${burns} blockedAttempts=${blockedAttempts} oldEpochAttempts=${oldEpochAttempts} ` +
    `recoveryProposals=${recoveryProposals} recoveryEarlyAttempts=${recoveryEarlyAttempts} ` +
    `recoveryExecutions=${recoveryExecutions}`,
  );
  assert.ok(cases >= 256, `expected at least 256 cases, ran ${cases}`);
  // The sweep must actually exercise the interesting paths, not vacuously pass.
  assert.ok(burns > 100, `too few burns exercised: ${burns}`);
  assert.ok(blockedAttempts > 100, `too few blocked attempts exercised: ${blockedAttempts}`);
  assert.ok(oldEpochAttempts > 50, `too few old-epoch attempts exercised: ${oldEpochAttempts}`);
  assert.ok(recoveryEarlyAttempts > 20, `too few early recovery attempts: ${recoveryEarlyAttempts}`);
  assert.ok(recoveryExecutions > 0, 'no recovery execution exercised');
});

test('recorded evidence: matrix, attacks and fee arithmetic', () => {
  const rows = d.evidenceMatrix.rows;
  assert.equal(rows.length, 52);
  assert.equal(rows.filter((r) => r.result === 'PASS').length, 21);
  assert.equal(rows.filter((r) => r.result === 'BLOCKED').length, 31);
  assert.ok(d.attacks.length > 0 && d.attacks.every((a) => a.result === 'BLOCKED'));
  // burn = minted + fee on the headline route: 1.00 = 0.94 + 0.06.
  const burned6 = Math.round(Number(d.headlineRoute.amountBurnedUsdc) * 1e6);
  assert.equal(burned6, Number(d.headlineRoute.mintedUsdc6dec) + Number(d.headlineRoute.cctpFeeUsdc6dec));
  assert.equal(burned6, 1000000);
});

test('recorded evidence: routeId, nonce and test-count consistency', () => {
  assert.equal(d.routeId, d.headlineRoute.routeId);
  assert.equal(d.headlineRoute.creditedRoutesRouteId, true);
  assert.ok(d.nextNonce > d.headlineRoute.nonce);
  const parts = ['contract', 'cli', 'circuit', 'evm', 'ops'];
  assert.equal(parts.reduce((sum, k) => sum + d.tests[k], 0), d.tests.total);
});

test('recorded evidence: recovery delay and reserve shortfall arithmetic', () => {
  assert.equal(d.recovery.delaySecs, RECOVERY_DELAY);
  assert.equal(d.recovery.earlyExecuteError, 'RecoveryTooEarly #27');
  const reserve = d.reserveCheck.evidence;
  assert.ok(BigInt(reserve.balanceDrained) < BigInt(reserve.requiredUsdStroops));
  assert.ok(BigInt(reserve.balanceAfter) >= BigInt(reserve.requiredUsdStroops));
  assert.equal(reserve.blockedError, 'ReserveShortfall #34');
});
