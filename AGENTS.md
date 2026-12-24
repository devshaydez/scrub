# Scrub

## Run

```sh
cd cli && npm ci && cd ..
node cli/bin/scrub.js verify
```

A pass ends with `RESULT: all public-data checks passed.`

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

`deployments.json` is rewritten only by `make deploy-testnet`.
