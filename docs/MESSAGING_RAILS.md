# Scrub messaging rails

No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x82887420…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/ba77dcadbe2e4020273e8f9875970857ab1269c9b28b3c5ec153d026df4b6e05), [approve](https://sepolia.basescan.org/tx/0xbd694b002f1290391f4409bca1f071f4efe0104d51e319ebd9d983e099e40e9f), [execute](https://sepolia.basescan.org/tx/0x6afcfe21daf9a9a8f3efb948758dddedfcdddc2689898fbdf9db3bcfdb9359fd) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/c0737b53b7b78a492c5719d1d817de2445aed3132b1bf0552325785c213926c9), [delivery](https://sepolia.arbiscan.io/tx/0x849e3b243be82b41198b92c4be9d59f5c2a1baca562ce23c778976e95ebe6fd8) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
