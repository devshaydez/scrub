import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { ExtIcon, ExtLink, Tech } from '../components/ui.jsx';
import { useUi } from '../lib/context.jsx';

const PROVEN = [
  'Groth16 reserves proof over BN254 bound to a signed report via Poseidon commitment.',
  'USDC/USD peg gate (Reflector + RedStone) and BTC/USD NAV quorum (Reflector + RedStone + Chainlink).',
  '2-of-3 distinct attestor signatures and treasurer route approval via native Soroban ML-DSA-65 (CAP-87).',
  'Policy limits, allowlisted destinations and vaults, nonces, expiry, and emergency pause.',
  'Circle CCTP burn on Stellar and direct mint into ScrubVaultV2 on Base Sepolia, supplied to Aave v3.',
  'Commitment-based vault positions with Groth16 ownership withdrawal proof and single-use nullifier.',
];

const NOT_CLAIMED = [
  'Quantum-private: ML-DSA-65 authenticates, but Groth16 on BN254 is not post-quantum for balance privacy.',
  'Private yield: commitment positions hide ownership mapping, while vault totals and hashes remain public.',
  'Trustless off-chain solvency: the proof shows attestors\' stated balances cover liabilities.',
  'Mainnet readiness, independent security audit, or production multi-party trusted setup.',
  'Axelar and LayerZero as settlement: both carry the route ID as an audit trail only.',
  'Customers, partnerships, or commercial traction: any fund profile named is illustrative market context.',
];

const FAQS = [
  {
    q: 'Who holds the money during a transfer?',
    a: 'On Stellar, the router contract holds the USDC funded by the treasury. When all four gates pass, it burns USDC through Circle CCTP; Circle mints directly into the vault on Base, which supplies it to Aave v3. No Scrub server or staff wallet sits in the path.',
  },
  {
    q: 'Can one compromised key drain the treasury?',
    a: 'No. A route requires at least two of three registered attestors to sign the reserves report, a valid ZK proof bound to that report, fresh agreeing oracle readings, the treasurer\'s ML-DSA-65 route signature, and policy compliance (cap, allowlists, nonce, expiry, pause).',
  },
  {
    q: 'What happens if an oracle feed goes stale or disagrees?',
    a: 'The route fails closed. Missing, stale, or disagreeing readings never count as agreement. The live testnet quorum is Reflector and RedStone for USDC/USD, and Reflector, RedStone, and Chainlink for BTC/USD.',
  },
  {
    q: 'Can transfers be stopped in an emergency?',
    a: 'Yes. While paused, attestations and routes revert with Paused #9. On testnet the admin is a single deployer key; production requires multisig and timelock governance.',
  },
  {
    q: 'How do funds leave the vault?',
    a: 'Holders submit a Groth16 ownership proof against their commitment position along with a single-use nullifier so the same position cannot be withdrawn twice. Vault totals and transaction hashes stay public.',
  },
  {
    q: 'Why did 1 USDC become 0.94 USDC on the headline route?',
    a: 'Circle\'s CCTP forwarding fee took 0.06 USDC from the minted amount on testnet (paid to the Circle forwarding relayer covering Base Sepolia gas). Scrub itself charged zero fees.',
  },
  {
    q: 'Is this audited or ready for mainnet funds?',
    a: 'No. This is a hackathon build running on public testnets with small test amounts, no audit, and a hackathon-grade trusted setup (three non-independent phase-2 contributions).',
  },
  {
    q: 'What would a testnet pilot involve?',
    a: 'Deploying a router instance with your attestor keys and spending caps on Stellar testnet, funding it with test USDC, executing one full CCTP route into a Base Sepolia vault, and re-checking it via scrub verify.',
  },
];

const PILOT_BRIEF = [
  '- Team / fund:',
  '- Treasury on Stellar?:',
  '- What you want to move and where:',
  '- Attestors you can bring (at least 2 of 3):',
  '- Target testnet window:',
  '- Anything Scrub should know:',
].join('\n');

const PILOT_URL = `https://github.com/devshaydez/scrub/issues/new?title=${encodeURIComponent('Testnet pilot request')}&body=${encodeURIComponent(PILOT_BRIEF)}`;

export function LimitsScreen({ screen }) {
  const { copyText } = useUi();

  return (
    <ScreenFrame screen={screen}>
      <header className="screen-head">
        <h1 id="limits-title">What is real, and what is not claimed.</h1>
        <p className="screen-head__lead">
          Scrub runs on public testnets (Stellar testnet, Base Sepolia, Arbitrum Sepolia) with small test amounts. Every caveat below is disclosed plainly rather than buried.
        </p>
      </header>

      <div className="limits-grid">
        <article className="limits-card limits-card--proven">
          <h2>Proven on testnet</h2>
          <ul>
            {PROVEN.map((item) => (
              <li key={item}>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="m3 8.5 3.2 3.2L13 4.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </article>

        <article className="limits-card limits-card--not">
          <h2>Explicitly not claimed</h2>
          <ul>
            {NOT_CLAIMED.map((item) => (
              <li key={item}>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
                </svg>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </article>
      </div>

      <Tech summary="Known technical limits in the deployed contracts" className="tech--block">
        <p>
          Initial attestors are fixed in the registry constructor with possession proofs; adding or rotating attestors is timelocked with guardian veto. Distinctness remains an off-chain trust assumption. Quorum limit changes are bounded on-chain and emit events, and loosening changes are timelocked 48h with guardian veto; admin is a 2-of-2 multisig, though one operator holds the keys on testnet. Contracts self-extend TTL on use, while idle contracts need keepalive before TTL expiry. Groth16 G1 and IC points are validated on-chain; G2 validation relies on Soroban&rsquo;s pairing host function. DIA, Pyth, and Band are not in the live quorum.
        </p>
        <p>
          <ExtLink href="https://github.com/devshaydez/scrub#scope-what-is-real-and-what-is-not-claimed">Read the full scope in README.md</ExtLink>
        </p>
      </Tech>

      <section className="sub-section" id="faq" aria-labelledby="faq-heading">
        <div className="sub-section__head">
          <h2 id="faq-heading">The questions a treasury asks first.</h2>
        </div>

        <div className="faq-list">
          {FAQS.map((item) => (
            <details className="faq-item" key={item.q}>
              <summary>{item.q}</summary>
              <div className="faq-item__body"><p>{item.a}</p></div>
            </details>
          ))}
        </div>
      </section>

      <section className="pilot-band" id="pilot" aria-labelledby="pilot-heading">
        <h2 id="pilot-heading">Bring one treasury workflow to testnet.</h2>
        <p>
          No real funds required. Run one end-to-end route with your own attestors, caps, and allowlists, then re-check every transaction hash using the public verify command.
        </p>
        <div className="pilot-band__actions">
          <a className="btn btn--primary" href={PILOT_URL} target="_blank" rel="noopener">
            Open pilot request on GitHub <ExtIcon />
          </a>
          <button type="button" className="btn btn--secondary" onClick={() => copyText(PILOT_BRIEF)}>
            Copy pilot brief
          </button>
        </div>
      </section>
    </ScreenFrame>
  );
}
