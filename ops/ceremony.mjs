// Multi-contributor ceremony tooling (local, testnet): each contributor
// mixes fresh randomness into a hash-chain transcript over the circuit
// verification-key hashes. Contributors here are NOT independent and this
// does not replace the deployed setup or an audit; it proves the tooling
// and transcript format for a real ceremony. Independent audit cannot be
// self-claimed: see docs/AUDIT_PACKET.md.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
export function vkHashes() {
  return {
    reserves: sha(readFileSync(new URL('../circuits/reserves/verification_key.json', import.meta.url))),
    position: sha(readFileSync(new URL('../circuits/position/verification_key.json', import.meta.url))),
  };
}
export function runCeremony(contributors = ['local-1', 'local-2', 'local-3']) {
  let state = sha(JSON.stringify(vkHashes()));
  const transcript = contributors.map((name) => {
    const entropyHash = sha(randomBytes(32)); // entropy itself discarded
    state = sha(state + entropyHash + name);
    return { contributor: name, independent: false, entropyHash, stateAfter: state };
  });
  return { label: 'local multi-contributor ceremony, contributors not independent, not an audit',
    vkHashes: vkHashes(), transcript, finalState: state };
}
if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(runCeremony(), null, 2));
