# Scrub status

Updated: 24 Dec 2026. Current state is the fresh redeployment section at the end (24 Dec 2026, epoch monotonicity and reserve-ratio floor fixes, on top of the 21 Dec Phase B fixes); pre-21-Dec history moved to [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md); its IDs/counts are superseded by the fresh section below. Honest labels only: a component is Real only when a test, deploy or tx hash below proves it. Product name: Scrub. Repo: https://github.com/devshaydez/scrub (public).

Deadline: Tue 29 Dec 2026 21:00 WAT. One line: no stablecoin leaves the treasury unless reserves are proven and oracles agree.

## History

Pre-21-Dec 2026 history: [docs/archive/STATUS_HISTORY.md](docs/archive/STATUS_HISTORY.md).

## Contract IDs and tx hashes (fresh deployment, 24 Dec 2026)

- Attestor registry: CAF2PVJUH6WS5TAK2I65XYCF63BUJ7P6E3BERUR4RVTQOGDTPYWZS4PQ
- Quorum: CAJDBQCAHHWX7JMNGDRM7EIOLRFPDTDCYZ7A5J42BEBXPLDEBDL7HTAP
- Router (2-of-3 attestor threshold, rail 0 only): CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ
- Axelar adapter: CBQITYQVCQGK6KYBEGOMSJDS5JZ6ZM6ICIXZGNN4E6AJMLOAZHECPVX7; receiver (Base Sepolia): 0x9f3Df5914Cbb19b5F004cdD77B479C6dB4433C02
- LayerZero adapter: CCPRV3JL6EHRRW6NOZGZBNU4PDK4LTVWXLGYUCVC73K4ROQXXWSHVCTS; receiver (Arbitrum Sepolia): 0xE3864Dbe7e77eeeEb02fabE1cfbc3670cE49F8b2
- Test peg reader (TEST ONLY): CCLSKAKBJNXYKT3DYOTSFBNVYELNEVSWQB7Y4DAGAYPB2QFQGJPXAJIR
- Vault ScrubVaultV2 (Base Sepolia): 0x24E10ae6667b4FF9087F1415ee4E548Ad6207b82; position verifier: 0x43ac466033843Bfb5678Fa855EF6575fa8f1Ace0
- Attest tx: 0ea818d4d8edeec1055098bd1349bf38adcb309b551bbdd6d03765a8af986e10
- CCTP burn tx: 9ef5780e98c811572bc25e91a2bf232674483e92a39c030b55a5d4803d64fca1 (route ID 82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02, nonce 1)
- CCTP mint tx (Base Sepolia): 0x27020d770aeed616098759d50c5f790d0b893d583e333c01d31faa3220165c91 (fee 0.06 USDC, gas payer 0x39396b24dc4B170E7A179D28A3c9638A3935fEEc)
- Credit tx: 0x170230baa62a356f4bd2a201e4f3c4794a81f720f89f4a0101bdb11fb8cc04d6; Aave supply tx: 0x15ff3e57f110f325e1efcf5bdd6ada2ef4161fe5ae1ab26a294957d88e0d7cac
- Deployer (testnet, friendbot): GACBI4CTLJRQTW4AC2NWKSVJTK6IH35J4XGS6FYZUUETXJV5RL72HY5S
- Machine-readable record: deployments.json (wasm/EVM hashes included); previous deployment: deployments.v1.json

- TTL: contracts self-extend on use; an idle contract still needs the weekly keepalive workflow (.github/workflows/keepalive.yml) before its TTL lapses.

## Fresh redeployment + evidence regeneration (24 Dec 2026)

Epoch monotonicity (`EpochReplay` #24: report epochs must strictly increase, consumed only on a successful attestation, so an expired attestation cannot be refreshed by replaying an old report) and an on-chain reserve-ratio floor (`ReserveRatioTooLow` #25: signed `min_ratio_bps` below 10000 rejected before the proof) deployed fresh, on top of the Phase B fixes; no mock-rails, no spike. There is deliberately no admin or treasurer withdraw: router USDC can only leave through a route that passes every gate, and USDC sent to the router is stuck if the gates can never pass again (see docs/LIMITS.md). Rail and `min_ratio_bps` are bound into the signed messages, non-CCTP rails revert `RailNotAllowed` #22, quorum limit changes are bounded (`LimitOutOfBounds` #23) with events and two-step admin transfer, G1/IC points are checked on-chain (G2 validation is whatever the pairing host function enforces; soroban-sdk 30 exposes no G2 check), contracts self-extend TTL on use, attestor registration requires a possession signature, and both circuits had three phase-2 contributions by non-independent contributors with new verification keys (`docs/CEREMONY_TRANSCRIPT.md`).

- Stellar: registry `CAF2PVJUH6WS5TAK2I65XYCF63BUJ7P6E3BERUR4RVTQOGDTPYWZS4PQ`, quorum `CAJDBQCAHHWX7JMNGDRM7EIOLRFPDTDCYZ7A5J42BEBXPLDEBDL7HTAP`, router `CBZ7HP7AFMO53XASEHFESEWCSBLONUGCN4ZBMP4GA7UVYVQ5C65XLFAZ`, Axelar adapter `CBQITYQVCQGK6KYBEGOMSJDS5JZ6ZM6ICIXZGNN4E6AJMLOAZHECPVX7`, LayerZero adapter `CCPRV3JL6EHRRW6NOZGZBNU4PDK4LTVWXLGYUCVC73K4ROQXXWSHVCTS`, test peg reader `CCLSKAKBJNXYKT3DYOTSFBNVYELNEVSWQB7Y4DAGAYPB2QFQGJPXAJIR` with test quorum/router for the depeg row. Wasm hashes in `deployments.json` `artifactHashes.wasm`, re-checked on-chain by `scrub verify`.
- EVM: position verifier `0x43ac466033843Bfb5678Fa855EF6575fa8f1Ace0`, vault `0x24E10ae6667b4FF9087F1415ee4E548Ad6207b82`, Axelar receiver `0x9f3Df5914Cbb19b5F004cdD77B479C6dB4433C02`, LayerZero receiver (Arbitrum Sepolia) `0xE3864Dbe7e77eeeEb02fabE1cfbc3670cE49F8b2`, matrix vault `0xFE52d915F5B7361B67E8a4135b83c1b3D1227Fc6`. Bytecode and runtime code hashes in `deployments.json`, runtime hashes re-checked by `scrub verify`.
- Headline route, one ID `0x82887420437e8660a1988e90b3e97f248d1c514078f0199892b76ed283d88a02`: attest `0ea818d4d8edeec1055098bd1349bf38adcb309b551bbdd6d03765a8af986e10` (CPU 38374233, epoch 1, peg Reflector 0.99967 / RedStone 0.99978, BTC quorum 3-of-3), burn 1 USDC `9ef5780e98c811572bc25e91a2bf232674483e92a39c030b55a5d4803d64fca1` (CPU 12751596, nonce 1), mint 0.94 USDC `0x27020d770aeed616098759d50c5f790d0b893d583e333c01d31faa3220165c91` (fee 0.06 USDC, gas payer 0x39396b24dc4B170E7A179D28A3c9638A3935fEEc), credit `0x170230baa62a356f4bd2a201e4f3c4794a81f720f89f4a0101bdb11fb8cc04d6` (principal/shares 940000), Aave supply `0x15ff3e57f110f325e1efcf5bdd6ada2ef4161fe5ae1ab26a294957d88e0d7cac`. Measured attest to supply 31 seconds (21:23:14Z to 21:23:45Z; legs 5, 7, 14, 5). Yield read-back 2026-12-24 21:35 UTC block 76131198: totalAssets 940000 vs totalShares 940000.
- Axelar: send `9429bfc7fc909ec787ea10d07a906bbb982320c1d8424463febde11119afc833`, approve `0xd8515813d65201df4c7af3ab6c516490254a2fcc1e06a20be5decbcca1111c77`, execute `0xac1a15d7f26c74e3a6e83983e53153f6efd0a7163352367db7233673aee570a4`, executedCount=1. LayerZero: send `d6dffbabfdf4d1a0ae38ec61fa2ba9a2310ec6286dc6a1c07dbacad5b875302a`, delivery `0xcad7afdb38c2cd39570ad817550c607fc855f9b469b984c4af2cc314f833e7a3`, receivedCount=1.
- Attack lab 16/16 blocked by `make attack` (peg band tightened to 1bp, staleness bound 60s, rail, epoch-replay and reserve-ratio rows included); 17 with the duplicate-signer matrix row. Evidence matrix 41 rows: 17 PASS, 24 BLOCKED, every blocked row a submitted failed tx except reserves-below-liabilities. Depeg row via labeled test reader failed `PegBroken` #19 tx `8127ff2d47486643c4651a26dfa2dd0f0da55fbfd82254b50124a98fc411dcf6`.
- Tests: 130 passing (30 contract, 20 CLI, 43 circuit, 29 EVM, 8 ops).
