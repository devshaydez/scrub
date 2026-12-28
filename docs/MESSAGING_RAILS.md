# Scrub messaging rails

Optional extras, not part of the core product. No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x32d366b6…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x32d366b6…`) | [send](https://stellar.expert/explorer/testnet/tx/82c0b5e7ee2234f552b9e661686a85a195a0dfe30198b1be5f1d3ed97142f4ff), [approve](https://sepolia.basescan.org/tx/0x10c912e07b459601e8d7b651aac08a836a874194ee6f0bb973304ffc92058f64), [execute](https://sepolia.basescan.org/tx/0x5dd6b01e7275a742ca3c3c3c2f4354f2a66ee8b88ec1e3b4e7342e260f0f3cc6) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:32d366b6…`) | [send](https://stellar.expert/explorer/testnet/tx/eeb3cde2b5b74ddbe0c6851842c60d5a8c0b3d1700a88f4b5a4d8c755906ff8f), [delivery](https://sepolia.arbiscan.io/tx/0x77ab3fc07109b285c4221592fd38858593ffae5abb450a2efc98d75e384af6e2) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
