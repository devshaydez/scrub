export PATH := $(HOME)/.cargo/bin:$(HOME)/.local/bin:$(PATH)

.PHONY: build test deploy-testnet demo verify attack circuits dashboard check-links judge
build:
	stellar contract build
test:
	cargo test --workspace
	cd cli && npm test
	cd evm && npm test
	cd circuits && npm test
	node --test ops/test/*.test.mjs
	node scripts/check-links.mjs
circuits:
	cd circuits && ./build.sh
deploy-testnet:
	node scripts/deploy.mjs
demo:
	node scripts/demo.mjs route-cctp
verify:
	node cli/bin/scrub.js verify
attack:
	node scripts/attack.mjs
dashboard:
	node scripts/dashboard-serve.mjs
check-links:
	node scripts/check-links.mjs
	node scripts/check-doc-hashes.mjs
judge:
	node scripts/judge.mjs
