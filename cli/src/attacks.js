// The 9 attack-lab scenarios. Expected outcomes follow one hard fact:
// Soroban's ML-DSA-65 host verifier traps (panics) on a bad signature, it
// does not return an error code. So signature attacks expect a host trap,
// and only checks the contract itself controls expect distinct error codes.
export const ATTACK_SCENARIOS = Object.freeze([
  {
    id: 1,
    name: 'Reserves below liabilities',
    gate: 'Gate 1: ZK reserves proof bound to signed report',
    expected: 'E_BAD_PROOF (or proof generation failure off-chain)',
    detail: 'Groth16 proof for reserves < liabilities must not verify on-chain; honest prover cannot even generate it.',
  },
  {
    id: 2,
    name: 'Proof for a different report',
    gate: 'Gate 1: ZK reserves proof bound to signed report',
    expected: 'E_COMMITMENT_MISMATCH',
    detail: 'Valid proof whose Poseidon commitment does not match the signed report commitment is rejected.',
  },
  {
    id: 3,
    name: 'Only one oracle agrees',
    gate: 'Gate 2: 2-of-3 oracle quorum on valuation price',
    expected: 'E_QUORUM_FAILED',
    detail: 'Fewer than 2 of 3 fresh oracle readings within the deviation band of the attested valuation price.',
  },
  {
    id: 4,
    name: 'Stale oracle plus outlier oracle',
    gate: 'Gate 2: 2-of-3 oracle quorum on valuation price',
    expected: 'E_STALE_ORACLE / E_QUORUM_FAILED',
    detail: 'One reading too old to count, one outside the deviation band; quorum cannot form.',
  },
  {
    id: 5,
    name: 'Flipped bit in treasurer signature',
    gate: 'Gate 3: ML-DSA-65 attestor + treasurer authorization',
    expected: 'Host trap (ML-DSA-65 verify panics; NOT an error code)',
    detail: 'Soroban ml_dsa_65_verify traps on an invalid signature, failing the whole transaction.',
  },
  {
    id: 6,
    name: 'Replayed route nonce',
    gate: 'Gate 3: ML-DSA-65 attestor + treasurer authorization',
    expected: 'E_NONCE_USED',
    detail: 'Second submission of an already-consumed treasurer nonce is rejected.',
  },
  {
    id: 7,
    name: 'Expired route authorization',
    gate: 'Gate 3: ML-DSA-65 attestor + treasurer authorization',
    expected: 'E_EXPIRED',
    detail: 'Route submitted after its signed expiry (Unix seconds) is rejected.',
  },
  {
    id: 8,
    name: 'Amount over policy cap',
    gate: 'Gate 4: policy/circuit breaker',
    expected: 'E_POLICY_LIMIT',
    detail: 'Route amount above the configured per-route cap is rejected even with valid signatures.',
  },
  {
    id: 9,
    name: 'Route while router is paused',
    gate: 'Gate 4: policy/circuit breaker',
    expected: 'E_PAUSED',
    detail: 'Any route attempted while the circuit breaker is engaged is rejected.',
  },
]);
