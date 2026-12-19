# Scrub dashboard

Static page, no build step. Reads `../deployments.json` live and shows the
four gates, the headline route steps with explorer links, and the attack lab
results recorded there. Nothing is hardcoded from memory; if the JSON changes,
the page changes.

Hosted: https://devshaydez.github.io/scrub/dashboard/
Local: `node dashboard/serve.mjs` then open http://localhost:4173/dashboard/
