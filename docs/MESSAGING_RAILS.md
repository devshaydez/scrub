# Scrub messaging rails

Optional extras, not part of the core product. No tokens move over these rails. Axelar and LayerZero carry the headline route ID as an audit trail only; Circle CCTP settles the USDC.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0xdd782c36…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0xdd782c36…`) | [send](https://stellar.expert/explorer/testnet/tx/cd85b67d9059cbff90142636eef8a1c30afe7205e9c74452fa2810d88b5d5524), [approve](https://sepolia.basescan.org/tx/0x304cb29b60c9665bbc2bd6b006d20c93bfdf0deb644339fb17e568fd2f52ebb6), [execute](https://sepolia.basescan.org/tx/0x80484036b6bce782ac5e921a0e2b071c3cdec081c8979080302f0288dc9172dc) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:dd782c36…`) | [send](https://stellar.expert/explorer/testnet/tx/baf6c350eb4ab32b12c08124bf91bd8db894367c5959c19fd98ff25f2ca0707d), [delivery](https://sepolia.arbiscan.io/tx/0xfac5ea6f8a36c3ff8514dc0e24fc9935f94c67297f308b798bb4f5643835c8d0) |

LayerZero delivery lands on Arbitrum Sepolia because Base Sepolia has no receive library for Stellar testnet EID 40600 (verified by the `LZ_UnsupportedEid` revert); Arbitrum Sepolia, Ethereum Sepolia and BSC testnet do. See [LIMITS.md](LIMITS.md).
