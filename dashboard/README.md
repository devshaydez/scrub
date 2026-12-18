# Scrub dashboard

**No stablecoin leaves the treasury unless reserves are proven and oracles agree.**

Static dashboard for Scrub, the proof-gated cross-chain treasury router on
Stellar testnet. It presents the gate matrix — (1) ZK reserves proof bound to
the signed report, (2) 2-of-3 oracle quorum on valuation price, (3) ML-DSA-65
attestor + treasurer authorization, (4) policy/circuit breaker — gating a real
Circle CCTP transfer into the destination vault, why single-gate approaches
(oracle-only, signature-only, proof-only) each leave a hole, and the attack
lab as innovation evidence: each bad route blocked by a named gate. Plain HTML/CSS/JS, no build step, no external CDN
dependencies; it works offline from a local file server.

## Run it

Recommended (serves the project root directory so `../deployments.json`
resolves):

```sh
node dashboard/serve.mjs        # from the project root directory
# open http://localhost:4173/dashboard/
```

Alternatives, also from the project root directory (serving the parent is
what lets the page fetch `deployments.json`):

```sh
python3 -m http.server 4173
# open http://localhost:4173/dashboard/

npx serve .                     # then open /dashboard/ on the printed URL
```

Opening `index.html` directly via `file://` renders the architecture and the
unverified state, but browsers block the `deployments.json` fetch from
`file://`, so use a local server to see recorded deployment data.

## Data and honesty rules

- The only data source is `../deployments.json` (fallbacks:
  `/deployments.json`, `./deployments.json`), written by the deployment side.
- With no `deployments.json`, or no `contracts.router` in it, the dashboard
  shows an explicit **"Not deployed yet, unverified"** banner, the four gate
  descriptions, the route flow, and empty contract/route/attack panels.
  No placeholder hashes, prices, amounts, or results are shown.
- Badges: **Real** (recorded contract id / tx hash, linked to
  stellar.expert testnet or Base Sepolia explorer), **Real** also covers Axelar/LayerZero testnet sends and Aave testnet yield; the local mock-rails contract is labeled MOCKED where shown,
  **Unverified** (not deployed or not recorded yet).
- Gate badges turn Real only from an explicit `gates` object in
  `deployments.json` (`zkProof`, `quorum`, `authorization`, `policy`).
  A recorded tx hash is shown as a link to check, not treated as proof a
  gate passed. Independent check: `scrub verify` in `../cli/`.
- Attack lab shows the 9 bad routes, the named gate that blocks each, and
  the expected outcome (scenario 5, a flipped treasurer signature bit,
  expects a Soroban host trap, not an error code), with recorded pass/fail
  from `deployments.json` when present; otherwise Unverified.

## Files

- `index.html` — page structure
- `styles.css` — dark institutional theme, responsive
- `app.js` — fetch + render; all deployment values are HTML-escaped
- `serve.mjs` — dependency-free static server (see above)
