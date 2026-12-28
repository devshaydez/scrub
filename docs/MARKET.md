# Scrub market

USDC can't leave the treasury until the reserves, the peg, and the signatures all prove valid on-chain.

This document separates three kinds of number. Observed numbers come from the reproducible snapshot in [market-snapshot.json](market-snapshot.json) or a cited source. Product numbers describe the current testnet build in the [README](../README.md). Everything else is labelled hypothesis, target, or planning estimate. Pricing in this document is a hypothesis to test in outreach, not a price anyone has paid.

Honest status first: Scrub has no pilot, no letter of intent, no customer, and no partner claimed here. BENJI and Spiko are market examples named from public sources. Nothing in this document says either issuer has been contacted, wants Scrub, or needs it.

## Observed market evidence

Reproduce with one command, no keys:

```sh
node scripts/market-snapshot.mjs
```

The committed snapshot was generated at 2026-12-28T10:20:53Z from public Horizon at https://horizon.stellar.org, head ledger 66232352 before the reads and 66232353 after. Asset identity is code plus issuer. Circle lists Stellar USDC as code USDC with issuer `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` on its [USDC contract addresses page](https://developers.circle.com/stablecoins/usdc-contract-addresses). Franklin Templeton lists BENJI on Stellar at issuer `GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5` on its [Benji contracts page](https://digitalassets.franklintempleton.com/benji/benji-contracts/), cross-checked against its [stellar.toml](https://www.franklintempleton.com/.well-known/stellar.toml), which states that 1 BENJI token corresponds to 1 share of the fund. Spiko SAFO is omitted from the snapshot because on Stellar it is a Soroban token contract, not a classic asset Horizon `/assets` can report the same way, so no SAFO figure is estimated.

| Observed at the snapshot above | Circle USDC | Franklin Templeton BENJI |
| --- | ---: | ---: |
| Supply outside issuer account | 446,281,160.2866450 USDC | 1,069,183,730.5998751 BENJI |
| Authorized trustlines | 2,653,323 | 1,418 |
| Total trustlines, all authorization states | 2,653,324 | 2,623 |
| Held in contracts | 131,196,291.5791017 USDC across 47,836 contracts | 0 BENJI across 0 contracts |
| Held in liquidity pools | 948,624.7401748 USDC across 925 pools | 0 BENJI across 0 pools |

Supply outside issuer is the exact stroop sum of every Horizon balance bucket plus claimable balance, liquidity pool, and contract amounts, as defined in the snapshot JSON. Trustlines are not holders with a balance: Horizon `/assets` does not return a count of accounts with a balance above zero in this response, so the snapshot records holders with balance as null rather than estimating it. An authorized trustline can hold zero.

Recent payments sample from the same snapshot: the 5,000 most recent Horizon `/payments` records, ledgers 66232266 to 66232352, a 430 second window. Of those records, 1,389 were successful USDC payments or path payments delivering USDC, gross volume received 247,926.1914498 USDC, median payment 15.61 USDC, largest payment 50,600 USDC, 104 distinct senders and 495 distinct recipients. BENJI had 0 payments in that sample. This is a short window sample, not a daily volume, and it must not be annualised. It excludes Soroban transfers through the Stellar Asset Contract, DEX trades, liquidity pool operations, claimable balance operations, and path payments where USDC is only the source asset, so true USDC movement is higher. Gross volume counts every hop, including exchange and market maker shuffling. It is not unique users, not treasury flow, and not demand for Scrub.

Wider context, from cited research rather than the snapshot: [RedStone Research, October 2026, data as of 16 October 2026](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/) put Stellar at $3.56B distributed tokenized RWAs with only about 0.1% (about $4.2M) used as DeFi collateral. [Blockworks Advisory Stellar Token Holder Report Q3 2026](https://app.blockworks.com/report/stellar-token-holder-report-q3-2026) put tokenized RWAs on Stellar at $4.10B at 30 September 2026. Different dates and counting methods, not directly comparable. The point they support is narrow: a multi-billion-dollar issued base exists on Stellar and very little of it moves into DeFi. They do not show that any issuer wants to move treasury USDC to Base, which is the thing outreach has to test.

What the snapshot does prove: the two assets Scrub's story depends on are real and large on Stellar mainnet, USDC moves constantly in classic payments, and a regulated tokenized fund share token sits on Stellar at a supply above one billion tokens with a small authorized trustline count and zero contract holdings in this read. What it does not prove: willingness to pay, treasury flow to a yield venue, or a buying trigger at any named issuer.

## Ideal customer profile

Primary ICP, hypothesis to validate: a Stellar RWA issuer or tokenized fund whose treasury holds customer USDC on Stellar and moves it to a Base yield venue, with a treasurer, a fund administrator or attestor who signs reserves reports, and a compliance owner who must show an auditor why each outflow was allowed.

Fit signals to look for in outreach, all to be confirmed per account rather than assumed:

- Issues or administers a tokenized fund, note, or share class on Stellar, or is preparing to.
- Holds operating or customer USDC on Stellar that is idle between subscriptions, redemptions, or venue allocations.
- Already pays for at least one of: fund administration, reserve attestation, custody policy tooling, or oracle NAV and proof of reserve feeds. Existing spend is the budget Scrub would attach to.
- Moves money cross-chain today through a manual sign-off chain, an exchange, or a custodian queue, and can name who signs what.
- Has an auditor, administrator, or regulator who asks for evidence after the fact and gets PDFs, screenshots, or email threads today.

Not the ICP for the first pilot, hypothesis: retail yield apps, DAOs without an accountable treasurer and attestor, issuers whose assets never leave Stellar, and any treasury that cannot name the person who would sign a route.

## Buying trigger

Hypothesis: nobody buys proof-gated routing as a nice to have. The trigger is an event that makes the manual chain fail an audit, a counterparty review, or an internal risk sign-off. Candidate triggers to test in outreach:

- A venue, lender, or distribution partner asks for on-chain evidence that outflows were backed and approved before it accepts the issuer's flow or collateral.
- An auditor or administrator flags that reserve attestations are periodic PDFs while money moves continuously, so a route can run on a stale attestation.
- The treasury starts moving USDC to a yield venue on another chain and the existing multisig or custodian policy cannot check reserves, peg, or valuation at the moment of the burn.
- An incident or near miss: a wrong destination, an over-cap transfer, a depeg window, or one compromised signer, after which the board asks what stops the next one mechanically.
- A new fund launch or share class where the control has to exist before the first customer dollar moves, because retrofitting it later means re-papering the treasury.

Outreach question that decides whether this section is real: "Walk me through the last time treasury USDC left Stellar. Who checked reserves, price, and destination, in what system, and what evidence exists now?" If the answer is a system that already binds those checks to the transfer itself, Scrub has no gap at that account and should say so.

## Prior art and the gap

Each row is what the cited source describes. The gap claim is limited to the join between them, not a claim that any row is weak at its own job.

| Prior art | What it does, per source | What it does not do in the cited source |
| --- | --- | --- |
| [Chainlink Proof of Reserve and Secure Mint](https://chain.link/blog/secure-mint) | Decentralized oracle networks verify off-chain or cross-chain reserves and publish them on-chain; Secure Mint lets a token contract require reserves to cover supply before minting, so unbacked minting reverts. | It gates minting against reserves. The cited source does not describe gating a Stellar treasury outflow to Base on reserves, peg, valuation, treasurer authorization, caps, and allowlists in the burn transaction itself. |
| [RedStone Proof of Reserve](https://docs.redstone.finance/docs/stage1-market-data/proof-of-reserve/) | Two layers: off-chain attestation from custodian, exchange, bank, or fund administrator sources, then on-chain publication as a verifiable feed protocols can consume. | It publishes the verified number. Enforcement is left to the consuming contract, and the cited docs do not describe a Stellar to Base treasury router that refuses the burn. |
| [Centrifuge with Chronicle Proof of Asset](https://Centrifuge.io/blog/centrifuge-q1-2026-recap) | Fund issuance and vault infrastructure on-chain, with Chronicle as primary oracle partner independently verifying reserve composition and holdings data for tokenized assets. | It is an issuance and verification stack for assets on its platform. The cited source does not describe proof-gating a third-party Stellar issuer's USDC outflow to an external Base yield venue. |
| [Accountable Data Verification Network](https://accountable.capital/dvn) and [Proof of Solvency](https://accountable.capital/proof-of-solvency) | Privacy-preserving verification of assets and liabilities across banks, custodians, exchanges, and wallets, with cryptographic proofs counterparties can check without seeing sensitive data. | It verifies and publishes financial health. Its own page states it does not manage, take custody of, or control the assets. It does not refuse a transfer. |
| [Fireblocks policy rules](https://support.fireblocks.io/hc/en-us/articles/29211687914268-Policy-rule-parameters) | Custody policy by source, destination, initiator, asset, amount, and approver threshold, enforced before signing. | Policy checks who, where, and how much. The cited parameters do not include a reserves proof, a peg band, or a valuation quorum evaluated by the Stellar contract at burn time. |
| [Coinbase custodial wallet transfer policies](https://docs.cdp.coinbase.com/wallets/custodial-wallets/transfer-policies) | Transfer policies restrict networks, destination allowlists, and maximum USD amount per transfer, checked before funds move. | Same shape as custody policy generally: strong on destination and amount, silent in the cited docs on reserve backing and peg state as conditions of the transfer. |
| Multisig and allowances, for example the [Safe Allowance Module](https://docs.candide.dev/wallet/plugins/allowance/) | Threshold signing for treasury transactions, and per-delegate token allowances with one-time or recurring limits enforced on-chain. | A multisig proves enough keys agreed. An allowance caps how much a delegate can spend. Neither, in the cited docs, checks that reserves cover liabilities or that USDC is on peg before the money leaves. |

The gap Scrub targets is the join: reserves proof bound to a signed report, peg and valuation quorum, on-chain reserve balance check, threshold attestor and treasurer signatures, caps and allowlists, all evaluated by the Stellar router before Circle CCTP burns any USDC, with a named error per failed gate. That is the current testnet build described in the [README](../README.md), including 21 bad routes blocked live on testnet in a 52-row evidence matrix. Proof of reserve feeds answer "is it backed". Custody policy answers "may these people send this much there". Scrub's claim is that the transfer itself should refuse unless both answers, plus price and destination, are valid in the same transaction. If a prospect already has that join from a vendor not listed here, that is a finding, not an objection to argue with.

## Pricing hypothesis

All pricing below is hypothesis. No customer has paid, been quoted, or agreed to any of it. The structure is what outreach tests, in this order: does the trigger exist, who owns the budget, then which shape fits.

- Route fee hypothesis: 5 basis points of routed USDC, charged only on a route that passes every gate and burns. A blocked route costs the customer nothing beyond network fees they already pay, because charging for refusals would punish the control working.
- Setup hypothesis: a one-time integration and configuration fee in the $5,000 to $15,000 range, covering attestor onboarding, cap and allowlist configuration, signer setup, and the shadow-mode period below. Waivable against a paid pilot only if that is what closes it; that trade is itself a hypothesis.
- SaaS hypothesis: $1,000 to $3,000 per month per issuer for the signer console, attestation epoch operations, monitoring, evidence exports, and support. Hypothesis range, to be replaced by the first real quote conversation.
- Pass-through, not margin: CCTP fees, Stellar network fees, and Base gas where the customer does not use Circle forwarding are the customer's costs at cost, itemised per route. Scrub does not mark up Circle's fee. That is a positioning hypothesis as much as a pricing one: the fee breakdown is part of the evidence packet.

Route fee arithmetic at the 5 basis point hypothesis, examples only: $10,000 routed is a $5 fee, $100,000 routed is a $50 fee, $1,000,000 routed is a $500 fee. The same arithmetic shows the risk in the model: at small route sizes the route fee alone does not pay for attestor operations, which is why the SaaS line exists. If prospects route rarely and large, the route fee carries it. If they route often and small, SaaS carries it. Outreach has to establish route size and frequency before either number means anything, and this document invents neither.

Pricing questions for outreach, in plain form: what does one manual treasury move cost in staff time today, what does the current attestation or custody policy contract cost per year, and would a per-route fee need procurement approval that a monthly SaaS line would not. Answers replace this section.

## Unit economics

Per-route costs, separated into observed, sourced, and planning estimate.

- CCTP forwarding fee, observed example: the headline testnet route burned 1.00 USDC on Stellar and minted 0.94 USDC on Base Sepolia. The 0.06 USDC difference is Circle's CCTP forwarding fee taken from the amount so no destination gas is needed. It is not a Scrub charge and it is not a percentage: 0.06 on 1 USDC does not mean 6% on any other size. Source: [README proof section](../README.md). Circle's own docs describe the forwarding fee as covering destination gas plus a service fee, quote the service fee for all other forwarding destinations at $0.05, and note the gas component is quoted dynamically. Source: [Circle Forwarding Service](https://developers.circle.com/cctp/concepts/forwarding-service). Stellar's CCTP guide describes quoting the fee per route before burning, with the protocol fee in basis points and the forwarding fee quoted separately. Source: [Stellar cross-chain USDC transfers](https://developers.stellar.org/docs/tokens/cross-chain-transfers). Planning rule: quote at route time, show the customer the exact fee before signing, never extrapolate the 0.06 testnet example.
- CCTP protocol fee, sourced shape: Circle charges a protocol fee in basis points of the transfer amount on the routes where it applies, separate from forwarding. Sources: the two Circle and Stellar pages above. The rate for a given Stellar to Base route is read from Circle's fee quote at route time, not copied into this document, because it can change.
- Soroban network fees, sourced shape: a Stellar smart contract transaction pays an inclusion fee plus a resource fee based on declared resource consumption, and simulation through RPC is the documented way to find the required resource fee before submitting. Source: [Stellar fees, resource limits, and metering](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering). Planning estimate, labelled hypothesis: budget network fees as a measured per-route line in the pilot, recorded in stroops from the actual attest and route transactions, converted at the XLM price on the day. No XLM figure is asserted here because the honest number comes from the pilot's own transactions.
- Base side costs, planning estimate: with Circle forwarding, destination gas is inside the forwarding fee above. Without it, someone pays Base gas to mint, credit, and supply. Who pays is a pilot configuration choice, recorded per route.
- KMS and signer operations, planning estimate labelled hypothesis: treasurer and attestor keys in a KMS or HSM rather than browser storage is a mainnet gate in [PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md). Budget hypothesis: $100 to $500 per month per issuer for managed KMS signing and key ceremony time, to be replaced by vendor quotes. The pilot measures signing latency and failure modes, not just cost.
- Attestor operations, planning estimate labelled hypothesis: the current build uses a 2-of-3 attestor threshold per the [README](../README.md). Someone has to run those signers, watch epoch freshness, and respond when an attestor is down. Budget hypothesis: $500 to $2,000 per month in operator time at pilot scale, whether that is Scrub-operated, issuer-operated, or split. If the issuer's administrator already signs attestations, the marginal cost may be near zero, which outreach must establish.
- External audit, planning estimate labelled hypothesis: mainnet follows an external audit, per the [README](../README.md) scope section. Budget hypothesis: $30,000 to $80,000 for a focused audit of the router, quorum, and registry contracts, to be replaced by auditor quotes. This is a fixed cost before mainnet revenue, which is why the SCF and audit bank path below matters.
- Support and evidence operations, planning estimate labelled hypothesis: included in the SaaS hypothesis above at pilot scale. The pilot times how long an evidence export and a blocked-route explanation actually take, because that is the work that scales with customers.

Break-even shape, hypothesis arithmetic only: at the 5 basis point route fee hypothesis, $1,000,000 routed in a month is $500 of route fees, so one mid-size issuer does not cover attestor operations on route fees alone. SaaS plus setup is what makes the first customers viable, and route fees only dominate if routed volume grows. If outreach shows issuers will pay SaaS but not a route fee, or the reverse, the model changes to match. Nothing here is a forecast.

## 90-day pilot offer

Offer design, all targets labelled as pilot targets to agree with the issuer before starting. No pilot exists yet. The pilot is sold as evidence, not as yield: at the end, the issuer holds a packet an auditor can re-check without trusting Scrub.

Phase 1, days 1 to 30, shadow mode. Scrub runs read-only against the issuer's real attestation cadence and planned routes. Every planned outflow gets a gate verdict: would pass, or would block and which gate. No funds move through Scrub. Integration work: attestor report format, reserve account identification, cap and allowlist draft, signer roles, evidence export format. Exit target: shadow verdicts on every planned route in the period, with each disagreement between shadow verdict and the manual decision explained in writing.

Phase 2, days 31 to 60, testnet and drills. The full route runs on Stellar and Base testnets with the issuer's own signers in the loop. Deliberate failure drills: stale attestation, depeg reading, one attestor signature, over-cap amount, wrong destination, revoked epoch. Each drill must block with its named error. Exit targets: every drill blocked, route receipts exported in the agreed format, operator time per route measured against the manual baseline from phase 1.

Phase 3, days 61 to 90, capped mainnet only if every mainnet gate below is met. Small hard cap agreed in writing, allowlisted destination and vault only, pause switch tested before the first route, timelocked recovery path documented and rehearsed. If any gate is unmet at day 61, phase 3 stays on testnet and the pilot still completes with the evidence packet. A pilot that ends without mainnet because a gate failed is a successful pilot if the packet shows why.

Metrics recorded throughout, reported whether flattering or not:

- Gate verdicts: routes evaluated, passed, blocked, and blocked by which gate.
- Drill results: failures injected versus failures caught, with transaction hashes for testnet drills.
- Reconciliation: reserve account balance at route time versus attested cap, and any break, however small.
- Fee truth: quoted CCTP and network fees versus actual fees per route, variance in USDC and in basis points of route size.
- Operator time: minutes per route for treasurer, attestor, and reviewer, against the manual baseline measured in phase 1.
- Latency: time from treasurer signature to burn, and burn to destination mint, per route.
- Exceptions: every pause, override attempt, stale epoch, and oracle disagreement, with who resolved it.

Integration surface, deliberately small: attestation report in, signer approvals, route request, evidence packet out. No change to how the issuer mints or redeems fund shares, no custody of customer assets by Scrub, and the issuer's existing administrator and custodian stay in place. If integration requires the issuer to replace its administrator or custodian, the pilot is scoped wrong.

Mainnet gates, all required before phase 3 touches real funds:

- External audit of the deployed contracts completed and findings addressed. Internal security work is documented in [AUDIT_PACKET.md](AUDIT_PACKET.md); it is not a substitute.
- Independent multi-party trusted setup ceremony for the proving keys, replacing the current transcript recorded in [CEREMONY_TRANSCRIPT.md](CEREMONY_TRANSCRIPT.md).
- Treasurer and attestor keys in KMS or HSM with rotation and recovery rehearsed. No signing keys in browser storage.
- Caps, allowlists, pause, and timelocked recovery configured, tested, and signed off by the issuer's compliance owner, including the recovery delay already in the build.
- Legal and compliance review by the issuer's own counsel on whether proof-gated routing changes any obligation they already have. Scrub does not give that advice.
- Incident runbook agreed: who can pause, who can cancel recovery, who talks to the venue and the administrator, tested in a drill.
- Fee quoting live at route time with the exact breakdown shown before signing, so the 0.06 testnet example is never mistaken for a rate.

## SDF, SCF, and the SEP and CAP path

Funding path, sourced: the Stellar Development Foundation grants page describes the Stellar Community Fund Build Award as up to $150,000 in XLM to take a validated idea to launch on Stellar, and notes that projects using Soroban smart contracts can access free security audits through the Soroban Audit Bank. Source: [Stellar grants and funding](https://stellar.org/grants-and-funding). Plan, hypothesis: an SCF Build Award application framed on the pilot above, with tranches tied to shadow mode, drills, and capped mainnet gates, and the Audit Bank as the first route to the external audit gate. No award, invitation, or audit slot is claimed here. SCF terms change, so the current handbook governs at application time, not this paragraph.

Standards path, sourced shape: Stellar Ecosystem Proposals are standards for interoperability built on top of the core network, while Core Advancement Proposals change the core protocol itself. Source: [Stellar Ecosystem Proposals](https://developers.stellar.org/docs/learn/fundamentals/stellar-ecosystem-proposals). Plan, hypothesis: after a pilot, propose a SEP for the attestation report and route receipt format, so an administrator, auditor, or venue can verify a Scrub route the same way across issuers. A CAP is only relevant if a core protocol change turns out to be necessary, and none is assumed in this plan. Standardising before a pilot would be writing a spec for a format no counterparty has used, so the order is pilot first, SEP second.

## Outreach, honestly

Current state: no pilot, no letter of intent, no customer, no partner, no paid or unpaid design partner claimed. The snapshot and the prior art table are the evidence base. They show a real issued base, real USDC movement, and real adjacent products. They do not show demand.

Outreach sequence, hypothesis: start with issuers and administrators where the fit signals above are visible in public, plus the attestation and oracle providers already selling into them, because they hear the trigger first. Lead with the last-route question from the buying trigger section, not with the technology. Show the blocked-route evidence only after the prospect describes their manual chain. Ask what one manual move costs, who signs, and what evidence the auditor accepted last time. Record every answer against the pricing and trigger hypotheses, and update this document when an answer replaces a hypothesis.

Kill criteria, stated in advance so they cannot be negotiated away later: if prospects consistently say the manual chain already binds reserves, price, and destination to the transfer, or that no auditor or counterparty will ever ask for that evidence, or that route sizes and frequency make both the route fee and SaaS hypotheses unpayable, then the ICP or the product is wrong and this document gets rewritten around that finding rather than defended.

## Sources

- Snapshot: [market-snapshot.json](market-snapshot.json), generated by [scripts/market-snapshot.mjs](../scripts/market-snapshot.mjs) from https://horizon.stellar.org. Reproduce with `node scripts/market-snapshot.mjs`.
- Circle USDC identity: https://developers.circle.com/stablecoins/usdc-contract-addresses
- Franklin Templeton BENJI identity: https://digitalassets.franklintempleton.com/benji/benji-contracts/ and https://www.franklintempleton.com/.well-known/stellar.toml
- RedStone Stellar RWA research: https://www.redstone.finance/research/next-phase-rwa-stellar-2026/
- Blockworks Stellar Token Holder Report Q3 2026: https://app.blockworks.com/report/stellar-token-holder-report-q3-2026
- Chainlink Secure Mint: https://chain.link/blog/secure-mint
- RedStone Proof of Reserve: https://docs.redstone.finance/docs/stage1-market-data/proof-of-reserve/
- Centrifuge Q1 2026 recap: https://Centrifuge.io/blog/centrifuge-q1-2026-recap
- Accountable DVN: https://accountable.capital/dvn and https://accountable.capital/proof-of-solvency
- Fireblocks policy rule parameters: https://support.fireblocks.io/hc/en-us/articles/29211687914268-Policy-rule-parameters
- Coinbase transfer policies: https://docs.cdp.coinbase.com/wallets/custodial-wallets/transfer-policies
- Safe Allowance Module: https://docs.candide.dev/wallet/plugins/allowance/
- Circle Forwarding Service: https://developers.circle.com/cctp/concepts/forwarding-service
- Stellar CCTP guide: https://developers.stellar.org/docs/tokens/cross-chain-transfers
- Stellar fees: https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering
- Stellar grants and SCF: https://stellar.org/grants-and-funding
- Stellar Ecosystem Proposals: https://developers.stellar.org/docs/learn/fundamentals/stellar-ecosystem-proposals
