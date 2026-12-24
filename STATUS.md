# Scrub status

Updated: 21 Dec 2026. Current state is the fresh redeployment section at the end (21 Dec 2026, Phase B fixes); pre-21-Dec history moved to [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md); its IDs/counts are superseded by the fresh section below. Honest labels only: a component is Real only when a test, deploy or tx hash below proves it. Product name: Scrub. Repo: https://github.com/devshaydez/scrub (public).

Deadline: Tue 29 Dec 2026 21:00 WAT. One line: no stablecoin leaves the treasury unless reserves are proven and oracles agree.

## History

Pre-21-Dec 2026 history: [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md).

## Contract IDs and tx hashes (fresh deployment, 21 Dec 2026)

- Attestor registry: CCUE2D5NXPIZRNYFPFKTO37JMPBSKPY3ULJ5XBA3USY7XFK2XVZELWNX
- Quorum: CAPFFNYHAYEOA5IEVXD5UKU3XUXC4OCL33SAN6BVDA5PXEQ5KKC5XBS3
- Router (2-of-3 attestor threshold, rail 0 only): CAIWA2IYY2AWTIOMT4Y54HU7P2LFLXCSG36T477J2FLXFYNTF445SXI5
- Axelar adapter: CCH224CODUEJ5R7JYJ4HFT3TFIMRTPX272QQSL2QNKX5PA4JKZWP5EP4; receiver (Base Sepolia): 0xC3e8eeF94933a8652724225a74aD4deA1a836682
- LayerZero adapter: CDXW3QVNIT6JD254NUXDC33F62CBFYCZEPLUYXVIQLV5CNIAGG6V74KL; receiver (Arbitrum Sepolia): 0xCf302561D3d2968d106Ef44D06e9c1fa3646C8b6
- Test peg reader (TEST ONLY): CC4SSMGMLELI2INWAEIXSFQJZS35LT4Y334WMDHTNCLWXLCEDY7MXA3P
- Vault ScrubVaultV2 (Base Sepolia): 0xb05e1ea9C1a92bfB4CB1b5255A09A16036A8043A; position verifier: 0xe7ff8DE1F74c31bbAcAc6ff5C8A5638e72F6E827
- Attest tx: 958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1
- CCTP burn tx: f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6 (route ID 3b5f394f8902bc6ce6e8793e2c3496b09eb6c270d8e530967541629919762cca, nonce 1)
- CCTP mint tx (Base Sepolia): 0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9 (fee 0.06 USDC, gas payer 0xeA144655E1bA19c4d428569266E21a25BFad7835)
- Credit tx: 0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6; Aave supply tx: 0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3
- Deployer (testnet, friendbot): GACBI4CTLJRQTW4AC2NWKSVJTK6IH35J4XGS6FYZUUETXJV5RL72HY5S
- Machine-readable record: deployments.json (wasm/EVM hashes included); previous deployment: deployments.v1.json

- Phase A TTL keepalive 21 Dec 2026: instance liveUntilLedgerSequence extended for all 8 Stellar contracts in deployments.json (router 6444002 -> 6899473, quorum 6444000 -> 6899472, registry 6440563 -> 6899470, others in scripts/keepalive.mjs output; extendTo 535679 ledgers). Weekly CI cron .github/workflows/keepalive.yml (needs STELLAR_SECRET secret).

## Fresh redeployment + evidence regeneration (21 Dec 2026)

Phase B contract fixes deployed fresh; no mock-rails, no spike. Rail and `min_ratio_bps` are bound into the signed messages, non-CCTP rails revert `RailNotAllowed` #22, quorum limit changes are bounded (`LimitOutOfBounds` #23) with events and two-step admin transfer, G1/IC points are checked on-chain (G2 validation is whatever the pairing host function enforces; soroban-sdk 30 exposes no G2 check), contracts self-extend TTL on use, attestor registration requires a possession signature, and both circuits had three phase-2 contributions by non-independent contributors with new verification keys (`docs/CEREMONY_TRANSCRIPT.md`).

- Stellar: registry `CCUE2D5NXPIZRNYFPFKTO37JMPBSKPY3ULJ5XBA3USY7XFK2XVZELWNX`, quorum `CAPFFNYHAYEOA5IEVXD5UKU3XUXC4OCL33SAN6BVDA5PXEQ5KKC5XBS3`, router `CAIWA2IYY2AWTIOMT4Y54HU7P2LFLXCSG36T477J2FLXFYNTF445SXI5`, Axelar adapter `CCH224CODUEJ5R7JYJ4HFT3TFIMRTPX272QQSL2QNKX5PA4JKZWP5EP4`, LayerZero adapter `CDXW3QVNIT6JD254NUXDC33F62CBFYCZEPLUYXVIQLV5CNIAGG6V74KL`, test peg reader `CC4SSMGMLELI2INWAEIXSFQJZS35LT4Y334WMDHTNCLWXLCEDY7MXA3P` with test quorum/router for the depeg row. Wasm hashes in `deployments.json` `artifactHashes.wasm`, re-checked on-chain by `scrub verify`.
- EVM: position verifier `0xe7ff8DE1F74c31bbAcAc6ff5C8A5638e72F6E827`, vault `0xb05e1ea9C1a92bfB4CB1b5255A09A16036A8043A`, Axelar receiver `0xC3e8eeF94933a8652724225a74aD4deA1a836682`, LayerZero receiver (Arbitrum Sepolia) `0xCf302561D3d2968d106Ef44D06e9c1fa3646C8b6`, matrix vault `0x0847f4f17286EDE10D3657b8Dc4C4ACef71FBD6B`. Bytecode and runtime code hashes in `deployments.json`, runtime hashes re-checked by `scrub verify`.
- Headline route, one ID `0x3b5f394f8902bc6ce6e8793e2c3496b09eb6c270d8e530967541629919762cca`: attest `958abf95f1c26b2d7d8426151e85d36dc6483d0bc7c7ba11cb48e89602059df1` (CPU 38252855, peg Reflector 0.99979 / RedStone 0.99980, BTC quorum 3-of-3), burn 1 USDC `f5dae744ff9bd82ac2207162b74583316bc250c9fc443af75b0b7122608b51d6` (CPU 12739224, nonce 1), mint 0.94 USDC `0x4a8421daa5e9f41c54be2e5f63afc51db1fc56ecfbcc38e1f52984cc8cbcddf9` (fee 0.06 USDC, gas payer 0xeA144655E1bA19c4d428569266E21a25BFad7835), credit `0x2847fc3b6219a97faf4f3e70350f11286a56fcfc9e21f80b0a1f947621b7a7b6` (principal/shares 940000), Aave supply `0xd4984e08f4e2a796ac20b01b3282e8d49cb496a1c2c257482113fdebce1998b3`. Measured attest to supply 29 seconds (08:53:26Z to 08:53:55Z). Yield read-back 2026-12-21 09:04 UTC block 74610071: totalAssets 940001 vs totalShares 940000, 1 base unit of interest.
- Axelar: send `c3efcef12624ae4db1f3722b906eb1249a56075af79e3ae4201b5c5bfdb00f06`, approve `0x420d7912103413ee776d4a4d811bb7ae78286362c6e681495612fa636eee7b8f`, execute `0xa4ebc6052b05ae0446a5bb371868c2ba80d76629041e190fe3cf0cdc5575dc7f`, executedCount=1. LayerZero: send `ec07bcc959fcab80fbbe45bc721f3499ff23051ff84efb08a70c9b1d63c4cd3c`, delivery `0xae11556a1360598e0ac82a52d038df827941ea11a2e524d7d41ec6655bef5e0d`, receivedCount=1.
- Attack lab 14/14 blocked by `make attack` (peg band tightened to 1bp, staleness bound 60s, rail row included); 15 with the duplicate-signer matrix row. Evidence matrix 39 rows: 17 PASS, 22 BLOCKED, every blocked row a submitted failed tx except reserves-below-liabilities. Depeg row via labeled test reader failed `PegBroken` #19 tx `33b7ec4cf687096609c42ccfe1857d219c5f2c3f7b1030eac4a00e5f325bf3dd`.
- Tests: 125 passing (25 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops).
