import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { ExtIcon } from '../components/ui.jsx';
import { useUi } from '../lib/context.jsx';

const FAQS = [
  {
    q: 'Who holds the money during a transfer?',
    a: 'On Stellar, the router contract holds the USDC the treasury funds it with. When a route passes all four gates, the router burns USDC through Circle CCTP; Circle mints it directly into the vault on Base, and the vault supplies it to Aave v3. No Scrub server or staff wallet sits in the path. On testnet, all of it is test money.',
  },
  {
    q: 'Who can move money out?',
    a: 'No single key can. A route needs at least two of three registered attestors to sign the reserves report, a valid reserves proof bound to that report, fresh price feeds that agree and stay in band, the treasurer’s signature over the exact route (amount, destination, vault, nonce and expiry), and the house rules: spending cap, allowlists and the emergency stop. Any failed check stops the route before the burn.',
  },
  {
    q: 'What happens if a price feed goes stale or disagrees?',
    a: 'The route fails closed. A missing, stale or disagreeing reading is never treated as agreement. The recorded evidence includes a stale-feed refusal and a USDC/USD peg failure refused with PegBroken #19; the peg failure was proven with a clearly labelled test price reader because live testnet USDC did not depeg. The live testnet quorum is Reflector and RedStone for USDC/USD, and Reflector, RedStone and Chainlink for BTC/USD.',
  },
  {
    q: 'Can we stop transfers in an emergency?',
    a: 'Yes. The router has a pause switch. While paused, attestations and routes are refused with Paused #9; the recorded attack lab includes a route attempted while paused. Unpausing resumes the normal checks. In this testnet build the admin role is a single testnet deployer key; production needs a multi-sig and a timelock.',
  },
  {
    q: 'How do funds leave the vault?',
    a: 'Positions are tracked by commitment inside the vault. A holder withdraws by proving ownership of their position, and each proof carries a one-time nullifier so the same position cannot be withdrawn twice. Amounts and transaction hashes remain public, so privacy covers who owns which position, not the size of the vault.',
  },
  {
    q: 'What does it cost?',
    a: 'On testnets everything is free test money. The intended production model is a per-route fee or a small fee on volume, paid by the fund, context only and not implemented in this build. Network fees on Stellar and Base would still apply on mainnet.',
  },
  {
    q: 'Is it audited or ready for real funds?',
    a: 'No. This is a hackathon build on public testnets: small test amounts, no audit, a hackathon-grade setup ceremony with three phase-2 contributions by non-independent contributors, admin-registered attestors with possession proofs and known contract limits documented in the repository. Nothing here is mainnet-ready.',
  },
  {
    q: 'What would a testnet pilot involve?',
    a: 'One real workflow on testnet: register attestors, set a cap and allowlists on the router, fund it with testnet USDC, run an attestation and a route through Circle CCTP into the vault, then re-check the result with the CLI. It takes a testnet deployment, test keys and the operator scripts in the repository, with no real funds.',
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

const PILOT_BODY = encodeURIComponent(PILOT_BRIEF);
const PILOT_URL = `https://github.com/devshaydez/scrub/issues/new?title=${encodeURIComponent('Testnet pilot request')}&body=${PILOT_BODY}`;

export function FaqScreen({ screen, onOpenIndex }) {
  const { copyText } = useUi();
  return (
    <ScreenFrame screen={screen} onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Treasurer FAQ</p>
        <h1 id="faq-title">The questions a treasury asks first.</h1>
        <p className="section__lead">Plain answers, grounded in what this testnet build actually does and does not claim.</p>
      </header>

      <div className="faq-grid">
        {FAQS.map((item) => (
          <details className="faq-item" key={item.q}>
            <summary>{item.q}</summary>
            <div className="faq-item__body"><p>{item.a}</p></div>
          </details>
        ))}
      </div>

      <div className="pilot-band" id="pilot">
        <div className="pilot-band__copy">
          <p className="eyebrow">Start a pilot</p>
          <h3>Bring one treasury workflow to testnet.</h3>
          <p>No customers are claimed and nothing here is mainnet-ready. A testnet pilot runs one route end to end (attestors, policy, attestation, burn, mint, credit and supply) and re-checks it from public data.</p>
        </div>
        <div className="pilot-band__actions">
          <a className="btn btn--primary" href={PILOT_URL} target="_blank" rel="noopener">
            Open a pilot request <ExtIcon />
          </a>
          <button className="btn btn--secondary" type="button" onClick={() => copyText(PILOT_BRIEF)}>Copy pilot brief</button>
        </div>
        <p className="pilot-band__note">Opens a GitHub issue on the public repository. Nothing is sent from this page.</p>
      </div>
    </ScreenFrame>
  );
}
