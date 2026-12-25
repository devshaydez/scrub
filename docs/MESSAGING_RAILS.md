# Scrub messaging rails

No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x82887420…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/c95a8d6cd94fb9ba3d8776a40253d91962db0b7fa3ded62cdce2ec0fd7f69dfe), [approve](https://sepolia.basescan.org/tx/0x9591ad757fa3ef3b45580de48fcf9e879a61f717cc4557686ea897fad75427b9), [execute](https://sepolia.basescan.org/tx/0x15ffb0af3ef95e820b062500df5feefbf8cb1d27bc1820f24b1047bc0401881c) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:82887420…`) | [send](https://stellar.expert/explorer/testnet/tx/00eee6b9cf46394e16cfb8956b6f069a255965a9d34f3fbd8c171aaf21d671aa), [delivery](https://sepolia.arbiscan.io/tx/0xce21e62367d6f89af37e98b0dad32aab2335f7c33bfaa572c85dbbe770c08c14) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
