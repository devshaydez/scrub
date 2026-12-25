# Scrub status

Updated: 25 Dec 2026. Current state is the fresh redeployment section at the end (25 Dec 2026, epoch monotonicity and reserve-ratio floor fixes, on top of the 21 Dec Phase B fixes); pre-21-Dec history moved to [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md); its IDs/counts are superseded by the fresh section below. Honest labels only: a component is Real only when a test, deploy or tx hash below proves it. Product name: Scrub. Repo: https://github.com/devshaydez/scrub (public).

Deadline: Tue 29 Dec 2026 21:00 WAT. One line: no stablecoin leaves the treasury unless reserves are proven and oracles agree.

## History

Pre-21-Dec 2026 history: [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md).

## Contract IDs and tx hashes (fresh deployment, 25 Dec 2026)

- Attestor registry: CDOQ6QTI23KXPJV3UUBPDQGADPW5IZD3NDURSBTPZUMOHS65DIYGKWJQ
- Quorum: CBSRUN4M5F6Y7DZIFA2CQUCPQ5BOKLJVYJZRGSB5FZOZEFTMBJILDVQD
- Router (2-of-3 attestor threshold, rail 0 only): CBJB4GHFWTAOXHVCQMIZIORBD62N4PZ4PALEUKRGVRSZHIK7P3J7SYMX
- Axelar adapter: CAZTYYVB566YRMXPJP2GJRVPTWLL2XDD7RJMW2UCK2QOI23PJ3CYDVPN; receiver (Base Sepolia): 0x4D6DEB929dDBeE29cfcb5D96dce5c335ac44A82f
- LayerZero adapter: CDLS7TKJ62LAI5HY64FPEOQAEKSEWJPKA4VB5I7HHENBUUROGKWEQWPG; receiver (Arbitrum Sepolia): 0x527772Fe50ac922ade02D8595801A70267060c9e
- Test peg reader (TEST ONLY): CAR6IFOEL62KRHCZIR7THE4VME4M2UYOLX4O7BBBUFXPY2DKTU3HX2S4
- Vault ScrubVaultV2 (Base Sepolia): 0x5eea9cB26482dFB25DE7815BcD9359f89A1e2f8C; position verifier: 0xD7cC9AEa935a1158fd675189E7460DA906c2eCb6
- Attest tx: 00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2
- CCTP burn tx: e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7 (route ID 82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02, nonce 1)
- CCTP mint tx (Base Sepolia): 0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5 (fee 0.06 USDC, gas payer 0x39396b24dc4B170E7A179D28A3c9638A3935fEEc)
- Credit tx: 0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264; Aave supply tx: 0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6
- Deployer (testnet, friendbot): GACBI4CTLJRQTW4AC2NWKSVJTK6IH35J4XGS6FYZUUETXJV5RL72HY5S
- Machine-readable record: deployments.json (wasm/EVM hashes included); previous deployment: deployments.v1.json

- TTL: contracts self-extend on use; an idle contract still needs the weekly keepalive workflow (.github/workflows/keepalive.yml) before its TTL lapses.

## Fresh redeployment + evidence regeneration (25 Dec 2026)

Epoch monotonicity (`EpochReplay` #24: report epochs must strictly increase, consumed only on a successful attestation, so an expired attestation cannot be refreshed by replaying an old report) and an on-chain reserve-ratio floor (`ReserveRatioTooLow` #25: signed `min_ratio_bps` below 10000 rejected before the proof) deployed fresh, on top of the Phase B fixes; no mock-rails, no spike. Recovery is timelocked admin+treasurer: admin proposes, 48-hour public delay, execution needs admin authorization plus treasurer ML-DSA-65 signature over the exact proposal, admin can cancel; no instant or single-key drain (see docs/LIMITS.md). Rail and `min_ratio_bps` are bound into the signed messages, non-CCTP rails revert `RailNotAllowed` #22, quorum limit changes are bounded (`LimitOutOfBounds` #23) with events and two-step admin transfer, G1/IC points are checked on-chain (G2 validation is whatever the pairing host function enforces; soroban-sdk 30 exposes no G2 check), contracts self-extend TTL on use, attestor registration requires a possession signature, and both circuits had three phase-2 contributions by non-independent contributors with new verification keys (`docs/CEREMONY_TRANSCRIPT.md`).

- Stellar: registry `CDOQ6QTI23KXPJV3UUBPDQGADPW5IZD3NDURSBTPZUMOHS65DIYGKWJQ`, quorum `CBSRUN4M5F6Y7DZIFA2CQUCPQ5BOKLJVYJZRGSB5FZOZEFTMBJILDVQD`, router `CBJB4GHFWTAOXHVCQMIZIORBD62N4PZ4PALEUKRGVRSZHIK7P3J7SYMX`, Axelar adapter `CAZTYYVB566YRMXPJP2GJRVPTWLL2XDD7RJMW2UCK2QOI23PJ3CYDVPN`, LayerZero adapter `CDLS7TKJ62LAI5HY64FPEOQAEKSEWJPKA4VB5I7HHENBUUROGKWEQWPG`, test peg reader `CAR6IFOEL62KRHCZIR7THE4VME4M2UYOLX4O7BBBUFXPY2DKTU3HX2S4` with test quorum/router for the depeg row. Wasm hashes in `deployments.json` `artifactHashes.wasm`, re-checked on-chain by `scrub verify`.
- EVM: position verifier `0xD7cC9AEa935a1158fd675189E7460DA906c2eCb6`, vault `0x5eea9cB26482dFB25DE7815BcD9359f89A1e2f8C`, Axelar receiver `0x4D6DEB929dDBeE29cfcb5D96dce5c335ac44A82f`, LayerZero receiver (Arbitrum Sepolia) `0x527772Fe50ac922ade02D8595801A70267060c9e`, matrix vault `0x8f893349890e155BF06D18b9F3EC6F0f128e4E3B`. Bytecode and runtime code hashes in `deployments.json`, runtime hashes re-checked by `scrub verify`.
- Headline route, one ID `0x82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02`: attest `00376548c6dadec06a426196921b216c6845187abc69b3f33ed87afa840defc2` (CPU 38374233, epoch 1, peg Reflector 0.99964 / RedStone 0.99970, BTC quorum 3-of-3), burn 1 USDC `e4b939fd344f2c923c03868775d73bf0027352a968df790bfb5113b0aed6ffb7` (CPU 12751596, nonce 1), mint 0.94 USDC `0x1221a4449579dd20178aa0eb69f3ea7aab9f1b33dd264e6fb255b5ecd0793af5` (fee 0.06 USDC, gas payer 0x39396b24dc4B170E7A179D28A3c9638A3935fEEc), credit `0x393fc405b7d03886fe4f771f5f19c2cd81dd451f496fec1dbef52b746e5d9264` (principal/shares 940000), Aave supply `0x16677c923dcd065335856a3a85232875015d4413b56ecba11250ce2043c97bd6`. Measured attest to supply 31 seconds (01:43:54Z to 01:44:25Z; legs 5, 6, 15, 5). Yield read-back 2026-12-25 02:06 UTC: totalAssets 940001 vs totalShares 940000.
- Axelar: send `ecca993f89b3444c3a3fe60585495ac4a104527a47b17231d7b04bae6cb91724`, approve `0xaf79db637d3644f3201be99e1cd8689c8ac21371a9ff93c3027c4bdec893e36c`, execute `0x5735e30b89786c497edf7a7b99eb3f574d2a6b4599b2d5b8c46f504c943fdc63`, executedCount=1. LayerZero: send `3ef81b1eb481d9cf47121abd67704cf673668169a86e14f3c7607d138e5e005c`, delivery `0x824ced234e087fee7205918b52c1d83a3abf1e426fbcacf2986d0bee7532a9f4`, receivedCount=1.
- Attack lab 16/16 blocked by `make attack` (peg band tightened to 1bp, staleness bound 60s, rail, epoch-replay and reserve-ratio rows included); 17 with the duplicate-signer matrix row. Evidence matrix 44 rows: 19 PASS, 25 BLOCKED, every blocked row a submitted failed tx except reserves-below-liabilities. Depeg row via labeled test reader failed `PegBroken` #19 tx `eed63954a1996cf3cd9a0930db6be2494d1b07f59f2e348d59c22b4228e2ec38`.
- Tests: 140 passing (35 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops).
