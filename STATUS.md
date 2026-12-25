# Scrub status

Updated: 25 Dec 2026. Current state is the fresh redeployment section at the end (25 Dec 2026, epoch monotonicity and reserve-ratio floor fixes, on top of the 21 Dec Phase B fixes); pre-21-Dec history moved to [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md); its IDs/counts are superseded by the fresh section below. Honest labels only: a component is Real only when a test, deploy or tx hash below proves it. Product name: Scrub. Repo: https://github.com/devshaydez/scrub (public).

Deadline: Tue 29 Dec 2026 21:00 WAT. One line: no stablecoin leaves the treasury unless reserves are proven and oracles agree.

## History

Pre-21-Dec 2026 history: [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md).

## Contract IDs and tx hashes (fresh deployment, 25 Dec 2026)

- Attestor registry: CD5LRKC4A5K5WOC4B3L6NHXWRLZAOMILK2PSCOCU3SSB4LUR5Q6J4ARH
- Quorum: CBAADQVJJNX2TFODRWCFT3B2PSPWRIF5AQAUWFAJQRWQ3N6USJERW5XV
- Router (2-of-3 attestor threshold, rail 0 only): CCM3NUDIS3QSJ37XUFCPTRFUW2YCUHIRI5I5F2KD3H7OJ7OOSB7ZV5ZI
- Axelar adapter: CAV76WP46LQZCKSQBCFYIGD5ZTLS54PCIWATNFJ7UBX5X6EZMCMUXN2W; receiver (Base Sepolia): 0x4e6626c0B6E8d4919698Ed6DcA7b54cD6D553f27
- LayerZero adapter: CAFPLCHXPIHVKMZUF7YYWV4B2GZDCWOVD6MCLLZEK64BES5RX5XLJ6MS; receiver (Arbitrum Sepolia): 0x310e7030D2b8B104223f602203acd0313f068503
- Test peg reader (TEST ONLY): CCECHWNBHZJREF2TLWZCFXQSEWFQ2BGM2JRF3EO2V2TYI4S63ZCAOEZV
- Vault ScrubVaultV2 (Base Sepolia): 0x283f481F65BDa9743DB9d9C61c02B2660bf51b71; position verifier: 0x50c0cc857De8eBd336EaB6e059BeDd65812d5023
- Attest tx: 2d47f615d98e779d999e80bf09c522d1e1b64de0431268791a30b4cc4d0f790a
- CCTP burn tx: 96a5d04ad77f11cfff2ea853658b561c4fd059f1bc0b4ff4cc8f222f7e9fd39d (route ID 82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02, nonce 1)
- CCTP mint tx (Base Sepolia): ee6c35cbd610b7c14ea569294584199c597a963d686397288d4adfcba46617b1 (fee 0.06 USDC, gas payer 0xaa4e98fAED1116034a11526824F2b2460F5a066C)
- Credit tx: 0xa60f2f58d3d4c61483032f0025458e92841ab85a336d6cf912aeed77362f906f; Aave supply tx: 0xfbcf8338c3a37c3e764c321fb7f646cf2cbf074a2e39bc60ef69ac3b488ff552
- Deployer (testnet, friendbot): GADUXD7PTSKNMG2VBNESTLXW7GG7Q2Z4TLOJ6DLQRMDLFWCZVPK5WWOS
- Machine-readable record: deployments.json (wasm/EVM hashes included); previous deployment: deployments.v1.json

- TTL: contracts self-extend on use; an idle contract still needs the weekly keepalive workflow (.github/workflows/keepalive.yml) before its TTL lapses.

## Fresh redeployment + evidence regeneration (25 Dec 2026)

Epoch monotonicity (`EpochReplay` #24: report epochs must strictly increase, consumed only on a successful attestation, so an expired attestation cannot be refreshed by replaying an old report) and an on-chain reserve-ratio floor (`ReserveRatioTooLow` #25: signed `min_ratio_bps` below 10000 rejected before the proof) deployed fresh, on top of the Phase B fixes; no mock-rails, no spike. Recovery is timelocked admin+treasurer: admin proposes, 48-hour public delay, execution needs admin authorization plus treasurer ML-DSA-65 signature over the exact proposal, admin can cancel; no instant or single-key drain (see docs/LIMITS.md). Rail and `min_ratio_bps` are bound into the signed messages, non-CCTP rails revert `RailNotAllowed` #22, quorum limit changes are bounded (`LimitOutOfBounds` #23) with events; loosening changes are timelocked 48h with guardian veto and admin is a 2-of-2 multisig, G1/IC points are checked on-chain (G2 validation is whatever the pairing host function enforces; soroban-sdk 30 exposes no G2 check), contracts self-extend TTL on use, attestor registration requires a possession signature, and both circuits had three phase-2 contributions by non-independent contributors with new verification keys (`docs/CEREMONY_TRANSCRIPT.md`).

- Stellar: registry `CD5LRKC4A5K5WOC4B3L6NHXWRLZAOMILK2PSCOCU3SSB4LUR5Q6J4ARH`, quorum `CBAADQVJJNX2TFODRWCFT3B2PSPWRIF5AQAUWFAJQRWQ3N6USJERW5XV`, router `CCM3NUDIS3QSJ37XUFCPTRFUW2YCUHIRI5I5F2KD3H7OJ7OOSB7ZV5ZI`, Axelar adapter `CAV76WP46LQZCKSQBCFYIGD5ZTLS54PCIWATNFJ7UBX5X6EZMCMUXN2W`, LayerZero adapter `CAFPLCHXPIHVKMZUF7YYWV4B2GZDCWOVD6MCLLZEK64BES5RX5XLJ6MS`, test peg reader `CCECHWNBHZJREF2TLWZCFXQSEWFQ2BGM2JRF3EO2V2TYI4S63ZCAOEZV` with test quorum/router for the depeg row. Wasm hashes in `deployments.json` `artifactHashes.wasm`, re-checked on-chain by `scrub verify`.
- EVM: position verifier `0x50c0cc857De8eBd336EaB6e059BeDd65812d5023`, vault `0x283f481F65BDa9743DB9d9C61c02B2660bf51b71`, Axelar receiver `0x4e6626c0B6E8d4919698Ed6DcA7b54cD6D553f27`, LayerZero receiver (Arbitrum Sepolia) `0x310e7030D2b8B104223f602203acd0313f068503`, matrix vault `0x2b7bDD70C52f2A7A79d0ff0e007a80C0aba6F765`. Bytecode and runtime code hashes in `deployments.json`, runtime hashes re-checked by `scrub verify`.
- Headline route, one ID `0x82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02`: attest `2d47f615d98e779d999e80bf09c522d1e1b64de0431268791a30b4cc4d0f790a` (CPU 38690605, epoch 1, peg Reflector 0.99977 / RedStone 0.99970, BTC quorum 3-of-3 (Reflector 49305.05 / RedStone 49275.18 / Chainlink 49279.78)), burn 1 USDC `96a5d04ad77f11cfff2ea853658b561c4fd059f1bc0b4ff4cc8f222f7e9fd39d` (CPU 13017182, nonce 1), mint 0.94 USDC `ee6c35cbd610b7c14ea569294584199c597a963d686397288d4adfcba46617b1` (fee 0.06 USDC, gas payer 0xaa4e98fAED1116034a11526824F2b2460F5a066C), credit `0xa60f2f58d3d4c61483032f0025458e92841ab85a336d6cf912aeed77362f906f` (principal/shares 940000), Aave supply `0xfbcf8338c3a37c3e764c321fb7f646cf2cbf074a2e39bc60ef69ac3b488ff552`. Measured attest to supply 27 seconds (04:42:29Z to 04:42:56Z; legs 5, 8, 12, 2). Yield read-back 2026-12-25 05:06 UTC: totalAssets 940001 vs totalShares 940000.
- Axelar: send `c95a8d6cd94fb9ba3d8776a40253d91962db0b7fa3ded62cdce2ec0fd7f69dfe`, approve `0x9591ad757fa3ef3b45580de48fcf9e879a61f717cc4557686ea897fad75427b9`, execute `0x15ffb0af3ef95e820b062500df5feefbf8cb1d27bc1820f24b1047bc0401881c`, executedCount=1. LayerZero: send `00eee6b9cf46394e16cfb8956b6f069a255965a9d34f3fbd8c171aaf21d671aa`, delivery `0xce21e62367d6f89af37e98b0dad32aab2335f7c33bfaa572c85dbbe770c08c14`, receivedCount=1.
- Attack lab 16/16 blocked by `make attack` (peg band tightened to 1bp, staleness bound 60s, rail, epoch-replay and reserve-ratio rows included); 17 with the duplicate-signer matrix row. Evidence matrix 48 rows: 21 PASS, 27 BLOCKED, every blocked row a submitted failed tx except reserves-below-liabilities. Depeg row via labeled test reader failed `PegBroken` #19 tx `ca9da14a19efc8f8e6147452f8cbc812fcc8a8612a038997e81d4da9bb9dc747`.
- Tests: 142 passing (37 contract, 22 CLI, 46 circuit, 29 EVM, 8 ops).
