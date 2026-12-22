import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { GateCards } from '../components/GateCards.jsx';

export function GatesScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} alt onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Gate inspector</p>
        <h1 id="gates-title">What each of the four gates saw on this transfer.</h1>
        <p className="section__lead">The four gates behind the steps: Proof (step 2), Prices (step 3), Signatures (steps 1 and 4), Rules (step 5). Each panel shows the values recorded for the headline route.</p>
      </header>

      <GateCards />

      <p className="gate-closing">If any one of these had failed, the transfer would not have run.</p>
    </ScreenFrame>
  );
}
