# Scrub messaging rails

Optional extras, not part of the core product. No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x299039c6…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x299039c6…`) | [send](https://stellar.expert/explorer/testnet/tx/f1c5a2d360b9a714eb68bacc90ff50fa0b6f74f3d56e18211e4df2ddbbc717ba), [approve](https://sepolia.basescan.org/tx/0xd5f68b13ded37a443e54fd1b283f47b46da846731b939c3c5a592094d127664a), [execute](https://sepolia.basescan.org/tx/0xfbd9fae1f933da46cb77072a3466d30d1ee09c84f370105deae7080b30647101) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:299039c6…`) | [send](https://stellar.expert/explorer/testnet/tx/ca8212af500dff65665de757e3ee9560462a97b86617910ff8a520a8b85d53fd), [delivery](https://sepolia.arbiscan.io/tx/0x67afa512a9e4ae66984bc50a9e03e5754017ab13eb2f43ee6c96540ca202ec3b) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
