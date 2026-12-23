# Scrub dashboard

A read-only Vite + React marketing showcase and evidence site explaining Scrub
and presenting the recorded testnet proof. No wallet connection, no signing, and
no fabricated data. Organized into 6 focused screens with hash routes so every
view works on static GitHub Pages hosting without server rewrites; all legacy
16-screen hash routes remain aliased seamlessly.

- Hosted: https://devshaydez.github.io/scrub/dashboard/
- Local: `node scripts/dashboard-serve.mjs` then open
  http://localhost:4173/scrub/dashboard/

## Screens

Marketing site (5 screens):

1. Overview (`#/`)
2. Live Route (`#/route`, with `#gates` and `#vault` anchors)
3. Attack Lab (`#/attacks`, tabs for Attack Lab, Evidence Matrix, and Error Registry)
4. Developers (`#/developers`, tabs for Contracts, CLI & Scripts, Route Request, and Operations & Audit)
5. Honest Limits (`#/limits`, with `#faq` and testnet pilot brief)

Standalone Workbench (separate app shell, no marketing nav/footer):

- Interactive Workbench (`#/demo` for Gate Simulator, `#/verify` for Live RPC Verifier)

## Visual system & assets

- **Backdrop:** `assets/cover-video.mp4` plays muted, looping smoothly behind
  the hero with a misty alpine lake CSS gradient fallback and readability scrim.
  The older architectural sketch poster image has been removed. Respects
  `prefers-reduced-motion` and provides a pause/play motion toggle.
- **Typography:**
  - `P22 Mackinac W01 Book` (with Georgia fallback) for editorial display headlines and numerals, matching the original Scrub editorial design language.
  - `Geist` (`assets/fonts/geist-latin.woff2`, SIL OFL) for body copy and UI controls.
  - `Geist Mono` (`assets/fonts/geist-mono-latin.woff2`, SIL OFL) for commands, hashes, addresses, and tabular metrics.
  - `Syne` 800 (`assets/fonts/syne-latin-800-normal.woff2`, SIL OFL) for the `Scrub` brand wordmark only.

## Data

All route hashes, contract addresses, oracle readings, attacks, evidence matrix
rows, and error definitions load dynamically from `../deployments.json` and
`../errors.json`.
