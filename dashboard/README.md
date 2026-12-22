# Scrub dashboard

A read-only Vite + React site explaining Scrub and showing the recorded testnet
evidence. No wallet connection, no signing and no fabricated data. The landing
and report are split into 16 screens, one topic per screen, with hash routes
(`#/screen`) so every screen works on static GitHub Pages hosting without server
rewrites.

- Hosted: https://devshaydez.github.io/scrub/dashboard/
- Local: `node scripts/dashboard-serve.mjs` then open
  http://localhost:4173/scrub/dashboard/ (pass a port as the first argument to
  change 4173)

## Screens

1. Cover (`#/`)
2. The problem (`#/problem`)
3. How it works (`#/how`)
4. Gate inspector (`#/gates`)
5. Live route (`#/route`)
6. Vault and yield (`#/vault`)
7. Attack lab (`#/attacks`)
8. Contracts (`#/contracts`)
9. Evidence matrix (`#/evidence`)
10. Build and integrate (`#/build`)
11. Error registry (`#/errors`)
12. Verify it yourself (`#/verify`)
13. Operations desk (`#/ops`)
14. Honest limits (`#/limits`)
15. Treasurer FAQ (`#/faq`)
16. Workflow preview (`#/console`)

The fixed nav links the main topics and a Screens index. Mobile uses the menu
sheet with all 16 screens grouped by topic. Every inner screen ends with
previous, all screens and next controls. There is no footer.

## Source and build

The React source lives in `frontend/`; the production build is committed to
`dashboard/`.

```sh
cd frontend
npm ci
npm run dev       # Vite dev server at http://localhost:5173/scrub/dashboard/
npm run build     # writes the production build into ../dashboard
npm run preview   # preview the production build at http://localhost:4173/scrub/dashboard/
```

`frontend/vite.config.js` sets `base: '/scrub/dashboard/'`, outputs to
`../dashboard`, and serves `deployments.json` and `errors.json` from the repo
root in dev and preview. `scripts/dashboard-serve.mjs` serves the built output
with the same `/scrub/dashboard/` path locally.

## Look

One light editorial system on white `#FFFFFF` with ink `#191919`. The opening
cover uses a serif headline from `P22 Mackinac W01 Book` (loaded from
OnlineWebFonts, with Georgia fallback), one supporting sentence, the copyable
verify command in the hero, and two CTAs. The verify command is what is being
sold, so it sits in the hero rather than further down the page.

Every screen carries the same shared backdrop behind the content. The nav is
transparent over the top of the cover, then switches to a frosted white bar as
soon as the page scrolls. Inner screens use the same paper, ink, `#F4F3F3` soft
panels, hairline rules and P22 Mackinac headlines, with Geist as the body and UI
font and the local Geist Mono for code and hashes.

Behind the cover is a local boomerang video backdrop:
`assets/cover-video.mp4` plays once while each frame is captured to an offscreen
canvas, then the frames ping-pong on a display canvas at 30 fps, forward to the
end and back to the start. While frames capture, the live video is shown;
`assets/cover-poster.jpg` and a CSS background sit underneath when the video is
still loading, blocked or has no codec. Reduced motion and Save-Data never
start the video. Scrolling the cover out of view pauses drawing.

Fonts: body and UI text is the local variable Geist (`assets/fonts/geist-latin.woff2`,
weight 100-900) and code and hashes use local Geist Mono; both are under the SIL
Open Font License 1.1 (`assets/fonts/OFL.txt`). Headlines are `P22 Mackinac W01
Book` with Georgia fallback, loaded from OnlineWebFonts; self-host a licensed
copy before production use. There are no Google Fonts requests.

The cover video (`assets/cover-video.mp4`) and poster (`assets/cover-poster.jpg`)
are local third-party/demo media assets; confirm licensing or replace with
original footage before production.

## Data

Every number, hash, address, status and count comes from `deployments.json` at
the repository root, or from `errors.json` for the error registry. The app tries,
in order:

1. `../deployments.json`
2. `./deployments.json`
3. `/deployments.json`
4. `/scrub/deployments.json`

If a field is missing, the section shows an "Unavailable" value or an explicit
empty state instead of a placeholder number. If the JSON cannot be loaded, each
live region shows an error with a "Try again" action. Transaction hashes and
addresses have copy buttons; identifiers link to public testnet explorers where
a block-explorer page exists. Non-transaction identifiers (report commitment,
attestation ID, route ID, position commitment, message IDs) are copy-only.

## What is interactive

- **Gate inspector** shows the four gates for the headline route: Proof, Prices,
  Signatures and Rules, with live and recorded evidence.
- **Attack lab and evidence filters** narrow the recorded rows by gate or result,
  with search and explicit no-match states.
- **Build and integrate** has four panels (operator scripts, CLI, contract entry
  points, route request). The route-request panel generates the JSON shape the
  treasurer signs; nothing is signed or sent.
- **Workflow preview** is an explicitly labelled deterministic dry run. Amount,
  vault, expiry, pause and nonce inputs plus injected failure checkboxes update
  the four gate results. It is built from the recorded testnet data and cannot
  connect a wallet, sign or send a transfer.
- **Verify it yourself** can run read-only browser checks against public Stellar
  testnet and Base Sepolia RPCs: RPC health, the two Stellar transactions, the
  vault contract and the three Base Sepolia transactions (receipt status and
  recorded block). Each check reports passed, failed or unreachable, with a
  checked-at time, a retry action and the CLI as fallback. Nothing is signed.
- **Operations desk** includes a signer receipt builder, a local signer service
  call to `127.0.0.1:8787` (keys never enter the browser), a guardrails
  simulation, a withdrawal evidence check, and JSON/CSV audit packet downloads.

## Files

- `frontend/index.html` - Vite HTML shell with SEO, Open Graph, Twitter, JSON-LD
- `frontend/src/App.jsx` - hash router, document metadata, backdrop and toast shell
- `frontend/src/screens/` - one component per screen
- `frontend/src/components/` - nav, screen frame, backdrop, UI primitives, gates
- `frontend/src/lib/` - formatting, derived values, data context, live RPC checks
- `frontend/src/styles.css` - all styling, responsive and reduced-motion rules
- `frontend/public/` - fonts, cover video and poster, social card, favicon
- `dashboard/` - committed production build output for GitHub Pages
- `scripts/dashboard-serve.mjs` - dependency-free local static server with range support

## States and accessibility

Every live region handles loading, empty and error states. Each screen keeps one
`h1`, ordered headings, a skip link to the main content, quiet focus feedback on
links and controls (no outline or glow rings), labelled controls, a fixed top
navigation that turns frosted on scroll, testnet disclosure in the mobile menu,
and mobile layouts that do not scroll sideways down to 320 px. Motion is disabled
under `prefers-reduced-motion`.

## Status

Scrub is a hackathon build running on public testnets (Stellar testnet, Base
Sepolia, Arbitrum Sepolia). Small test amounts, no audit, no customers claimed.
See `../STATUS.md` and `../deployments.json` for the machine-readable record.
