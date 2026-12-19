# Scrub demo script (2 minutes, Shay records)

One continuous screen session. No jargon. Every number below is from
deployments.json and the README evidence table.

## 0:00-0:20 Problem
Screen: dashboard https://devshaydez.github.io/scrub/dashboard/
Say: "A fund treasurer moving dollars into yield today waits on a PDF and
an email sign-off. Nothing stops the transfer if the reserves, the price or
the approval is wrong. Scrub makes the transfer itself check all four
before any money moves."

## 0:20-0:50 Verify in a terminal
Screen: terminal, run exactly:
`git clone https://github.com/devshaydez/scrub.git && cd scrub/cli && npm ci && cd .. && node cli/bin/scrub.js verify`
Say: "No keys, no funds. This checks the live contracts and the route
transaction against public Stellar data." Let the PASS lines show.

## 0:50-1:30 One route, start to finish
Screen: dashboard headline route, click each explorer link in order.
Say: "One route ID, 0x93bbfdd1, the whole way. Attestors signed the reserves
report and the proof checked on Stellar. One USDC burned. Ninety-four cents
minted straight into the vault on Base, the difference is Circle's fee.
Credited under the same ID, then supplied to Aave where it earns interest.
Attest to supply took 26 seconds, measured from the explorer timestamps."

## 1:30-1:50 One blocked attack
Screen: failed depeg transaction
https://stellar.expert/explorer/testnet/tx/dddc0ca071b26f31ec083c705d64efdda5ebf13f65a8c127e02658d29f23f392
Say: "When the dollar price breaks, the route refuses. This transaction
failed on-chain with PegBroken. The test reader is labeled, because the live
price did not break that day. Thirteen bad routes are blocked like this,
each by a named check."

## 1:50-2:00 Honest limits
Screen: README scope section.
Say: "Testnet only, test amounts, no customers claimed. The proof setup is
hackathon grade and a production ceremony is documented, not claimed.
Everything you just saw is linked in the README, check it yourself."
