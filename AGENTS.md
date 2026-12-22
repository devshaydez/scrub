# Scrub

Proof-gated cross-chain treasury router on Stellar testnet: a ZK reserves proof, oracle quorum and peg gate, and ML-DSA-65 authorization must pass before USDC moves via Circle CCTP into a Base Sepolia Aave vault. Built for Stellar Hacks: Full Orbit. Testnet only; never commit keys.

## Run

Judge path, Node 24, no keys and no environment variables needed:

```sh
cd cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

A pass ends with `RESULT: all public-data checks passed.`

Full rebuild needs Rust 1.100.1, stellar-cli 30.1.0, circom 2.2.3 and Foundry for EVM work; see "How to run" in README.md.

Evidence site locally (optional, Node 24, no env vars; reads `deployments.json` and `errors.json` from repo root):

```sh
cd frontend && npm ci
npm run dev       # http://localhost:5173/scrub/dashboard/
npm run build     # writes ../dashboard
npm run preview   # http://localhost:4173/scrub/dashboard/
```

## Test

```sh
make test
node scripts/check-links.mjs
```

## Rule

`deployments.json` is the recorded deployment and evidence. Do not rewrite it by hand or from any other command; it is rewritten only by `make deploy-testnet`.
