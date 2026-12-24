# Scrub messaging rails

No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x3b5f394f…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x3b5f394f…`) | [send](https://stellar.expert/explorer/testnet/tx/c3efcef12624ae4db1f3722b906eb1249a56075af79e3ae4201b5c5bfdb00f06), [approve](https://sepolia.basescan.org/tx/0x420d7912103413ee776d4a4d811bb7ae78286362c6e681495612fa636eee7b8f), [execute](https://sepolia.basescan.org/tx/0xa4ebc6052b05ae0446a5bb371868c2ba80d76629041e190fe3cf0cdc5575dc7f) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:3b5f394f…`) | [send](https://stellar.expert/explorer/testnet/tx/ec07bcc959fcab80fbbe45bc721f3499ff23051ff84efb08a70c9b1d63c4cd3c), [delivery](https://sepolia.arbiscan.io/tx/0xae11556a1360598e0ac82a52d038df827941ea11a2e524d7d41ec6655bef5e0d) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
