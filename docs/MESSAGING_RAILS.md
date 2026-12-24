# Scrub messaging rails

No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x82887420…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/9429bfc7fc909ec787ea10d07a906bbb982320c1d8424463febde11119afc833), [approve](https://sepolia.basescan.org/tx/0xd8515813d65201df4c7af3ab6c516490254a2fcc1e06a20be5decbcca1111c77), [execute](https://sepolia.basescan.org/tx/0xac1a15d7f26c74e3a6e83983e53153f6efd0a7163352367db7233673aee570a4) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/d6dffbabfdf4d1a0ae38ec61fa2ba9a2310ec6286dc6a1c07dbacad5b875302a), [delivery](https://sepolia.arbiscan.io/tx/0xcad7afdb38c2cd39570ad817550c607fc855f9b469b984c4af2cc314f833e7a3) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
