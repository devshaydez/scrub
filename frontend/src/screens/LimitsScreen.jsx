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
  'Production gates: external audit and an independent multi-party trusted-setup ceremony gate mainnet.',
  'Axelar and LayerZero as settlement: both carry the route ID as an audit trail only.',
  'Target market: tokenized funds issuing on Stellar whose treasurers move USDC to a yield venue; funds named are market examples.',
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
    a: 'Yes. While paused, attestations and routes revert with Paused #9. Admin is a 2-of-2 multisig; loosening changes are timelocked 48h with guardian veto.',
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
    q: 'What security work is done, and what gates mainnet?',
    a: 'Internal security work is evidenced: tests, property sweeps, bad routes blocked live, CI dependency and static audits, and an audit packet prepared for an independent auditor. External audit and an independent multi-party ceremony gate mainnet.',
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
        <h1 id="limits-title">What is proven, and where the boundaries are.</h1>
        <p className="screen-head__lead">
          Proven on Stellar, Base Sepolia and Arbitrum Sepolia testnets; every boundary below is stated plainly.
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
          <h2>Scope boundaries</h2>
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
          Initial attestors are fixed in the registry constructor with possession proofs; adding or rotating attestors is timelocked with guardian veto. Distinctness remains an off-chain trust assumption. Quorum limit changes are bounded on-chain and emit events, and loosening changes are timelocked 48h with guardian veto; admin is a 2-of-2 multisig with 48h timelock and guardian veto; on testnet one operator holds the keys, and a pilot assigns them to separate operators. Contracts self-extend TTL on use, while idle contracts need keepalive before TTL expiry. Groth16 G1 and IC points are validated on-chain; G2 validation relies on Soroban&rsquo;s pairing host function. DIA, Pyth, and Band are not in the live quorum.
        </p>
        <p>
          <ExtLink href="https://github.com/devshaydez/scrub#scope-and-trust-boundaries">Read the full scope in README.md</ExtLink>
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
