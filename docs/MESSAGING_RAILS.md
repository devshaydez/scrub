# Scrub messaging rails

No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x82887420…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/ecca993f89b3444c3a3fe60585495ac4a104527a47b17231d7b04bae6cb91724), [approve](https://sepolia.basescan.org/tx/0xaf79db637d3644f3201be99e1cd8689c8ac21371a9ff93c3027c4bdec893e36c), [execute](https://sepolia.basescan.org/tx/0x5735e30b89786c497edf7a7b99eb3f574d2a6b4599b2d5b8c46f504c943fdc63) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/3ef81b1eb481d9cf47121abd67704cf673668169a86e14f3c7607d138e5e005c), [delivery](https://sepolia.arbiscan.io/tx/0x824ced234e087fee7205918b52c1d83a3abf1e426fbcacf2986d0bee7532a9f4) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
