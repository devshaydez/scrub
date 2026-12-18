export PATH := $(HOME)/.cargo/bin:$(HOME)/.local/bin:$(PATH)

.PHONY: build test deploy-testnet demo verify attack circuits dashboard
build:
	stellar contract build
test:
	cargo test --workspace
	cd cli && npm test
	cd evm && npm test
	cd circuits && npm test
circuits:
	cd circuits && ./build.sh
deploy-testnet:
	node scripts/deploy.mjs
demo:
	node scripts/demo.mjs all
verify:
	node cli/bin/scrub.js verify
attack:
	node scripts/attack.mjs
dashboard:
	node dashboard/serve.mjs
