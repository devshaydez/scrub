# Scrub dashboard

A read-only static site explaining Scrub and showing the recorded testnet evidence.
No build step, no framework, no wallet connection. The landing is five linked
screens, each a separate HTML page with a shared nav, footer and prev/next flow:
Cover (`index.html`), The problem (`problem.html`), How it works (`how.html`),
Live proof (`proof.html`) and the Evidence report (`report.html`). The report keeps
Attack lab, Contracts and evidence, Build and integrate, Verify it yourself,
Operations desk, Honest limits, Treasurer FAQ and pilot, and Workflow preview.

- Hosted: https://devshaydez.github.io/scrub/dashboard/
- Local: `node dashboard/serve.mjs` then open http://localhost:4173/dashboard/
  (pass a port as the first argument to change 4173)

## Look

The whole page is one light editorial system on white `#FFFFFF` with ink
`#191919`. The opening cover uses a serif headline from `P22 Mackinac W01 Book`
(loaded from OnlineWebFonts, with Georgia fallback), one supporting sentence, two
CTAs, and a translucent bottom panel anchored to the last pixel of the first
viewport.
The inner screens and report use the same paper, ink, `#F4F3F3` soft panels,
hairline rules and P22 Mackinac headlines, with Geist as the body and UI font and
the local Geist Mono for code and hashes. Each landing screen carries a
`Screen NN / 05` bar and a previous/next screen footer. Scrub's proof green stays
a sparing accent for pass states and live regions.

The nav is fixed and transparent over the top of the cover, then switches to a
frosted white bar as soon as the page scrolls so the cover panel never slides
under transparent links.

Behind the cover is a local boomerang video backdrop:
`assets/cover-video.mp4` plays once while each frame is captured to an offscreen
canvas (about 240 frames at 24 fps, deduplicated by `currentTime`, capped at
960 px wide), then the frames ping-pong on a display canvas at 30 fps, forward
to the end and back to the start, forever. While frames capture, the live video
is shown; `assets/cover-poster.jpg` and a CSS background sit underneath when the
video is still loading, blocked or has no codec. Reduced motion and Save-Data
never start the video. Scrolling the cover out of view pauses drawing.

Fonts: body and UI text is the local variable Geist (`assets/fonts/geist-latin.woff2`,
weight 100-900) and code and hashes use local Geist Mono; both are under the SIL
Open Font License 1.1 (`assets/fonts/OFL.txt`). Headlines are `P22 Mackinac W01
Book` with Georgia fallback, loaded from OnlineWebFonts; self-host a licensed copy
before production use. There are no Google Fonts requests.

The cover video is local (`assets/cover-video.mp4`) and the poster
(`assets/cover-poster.jpg`) is a local fallback. Both are third-party/demo media
assets; confirm licensing or replace with original footage before production.

## Data

Every number, hash, address, status and count on the page comes from
`deployments.json` at the repository root. The page tries, in order:

1. `../deployments.json`
2. `./deployments.json`
3. `/deployments.json`

If a field is missing, the section shows an "Unavailable" value or an explicit
empty state instead of a placeholder number. If the JSON cannot be loaded, each
live region shows an error with a "Try again" action. Transaction hashes and
addresses have copy buttons; transaction, contract and account identifiers link
to their public testnet explorers. Non-transaction identifiers (report
commitment, attestation ID, route ID, position commitment, message IDs) are
copy-only because they do not resolve to a block-explorer page.

## What is interactive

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

## Files

- `index.html` - cover screen (screen 01)
- `problem.html` - The problem (screen 02)
- `how.html` - How it works and gate inspector (screen 03)
- `proof.html` - Live proof: route lifecycle, fees, vault and yield (screen 04)
- `report.html` - Evidence report: attack lab, contracts, build, verify, ops desk, limits, FAQ, workflow preview (screen 05)
- `styles.css` - all styling, responsive rules, reduced-motion rules
- `app.js` - data loading, formatting, rendering, filters, copy, live checks, states
- `serve.mjs` - dependency-free local static server with byte-range support
- `assets/fonts/` - local Geist (variable latin) and Geist Mono fonts, plus their OFL license
- `assets/cover-video.mp4` - local cover backdrop video, ping-ponged on canvas
- `assets/cover-poster.jpg` - opening-cover poster and no-video fallback
- `assets/og-image.png` - 1200x630 social card used by Open Graph and Twitter meta tags
- `favicon.svg` - site icon

## States and accessibility

Every live region handles loading, empty and error states. The page keeps one
`h1`, ordered headings, a skip link to the main content, quiet focus feedback on
links and controls (no outline or glow rings), labelled controls, a fixed top
navigation that turns frosted on scroll, testnet disclosure in the mobile menu
and footer, and mobile layouts that do not scroll sideways down to 320 px. Motion
is disabled under `prefers-reduced-motion`.

## Status

Scrub is a hackathon build running on public testnets (Stellar testnet,
Base Sepolia, Arbitrum Sepolia). Small test amounts, no audit, no customers
claimed. See `../STATUS.md` and `../deployments.json` for the machine-readable
record.
