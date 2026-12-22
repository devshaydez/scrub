import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { ExtLink, Tech } from '../components/ui.jsx';

const LIMITS = [
  ['Testnet only, small test amounts, no audit.', 'Nothing here is mainnet-ready or production-ready.'],
  ['The attestors still attest.', 'Scrub makes their report enforceable and auditable but does not claim trustless solvency.'],
  ['The proof system’s setup is hackathon-grade, not production.', 'Three phase-2 contributions by non-independent contributors (same operator/machine), disclosed in the repository.'],
  ['Not quantum-private.', 'Signatures are post-quantum, but the reserves proof is not, so balance privacy would not survive a large quantum computer.'],
  ['No customers or traction are claimed.', 'The two profiles on this page are illustrative, not customers.'],
  ['Axelar and LayerZero carry the route ID as an audit trail.', 'No money moves over them; Circle CCTP settles the USDC.'],
];

export function LimitsScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Honest limits</p>
        <h1 id="limits-title">What is real, and what is not claimed.</h1>
        <p className="section__lead">A hackathon build on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia). Small test amounts, no audit, no customers claimed.</p>
      </header>

      <ul className="limits-list">
        {LIMITS.map(([head, body]) => (
          <li key={head}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" /></svg>
            <span><strong>{head}</strong> {body}</span>
          </li>
        ))}
      </ul>

      <Tech summary="Technical detail: known limits in the deployed contracts" className="tech--block limits-more">
        <p>Stated plainly in the repository rather than changed silently: distinct attestors are admin-registered with a possession proof at registration, so distinctness is still an admin-trust assumption (one operator could hold multiple IDs); quorum limit changes are bounded on-chain and emit events, and admin transfer is two-step, but the admin remains a trusted operator; contracts self-extend TTL on use, but an idle contract still needs a keepalive before its TTL lapses; Groth16 G1 and IC points are checked on-chain, while G2 validation is whatever the Soroban pairing host function enforces; the trusted setup had three phase-2 contributions by non-independent contributors, not a production ceremony; <code>mock-rails</code> and spike contracts remain in the repo for tests but are not deployed and not wired into the router (non-CCTP rails revert <code>RailNotAllowed</code> #22).</p>
        <p><ExtLink href="https://github.com/devshaydez/scrub#scope-what-is-real-and-what-is-not-claimed">Read the full scope in the README</ExtLink></p>
      </Tech>
    </ScreenFrame>
  );
}
