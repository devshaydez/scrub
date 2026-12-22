# Scrub details

Detail moved out of the README so the front page stays short. Figures come from `deployments.json`.

## Environment variables

None of these are needed for the judge-path command in the README; every one is optional with a public-testnet default, or only used by deploy, demo, ops or EVM scripts. Names only are listed in [`.env.example`](../.env.example); never commit real values.

| Variable | Used for |
| --- | --- |
| `AMOUNT_STROOPS` | Demo CCTP route amount override |
| `ARBITRUM_SEPOLIA_RPC_URL` | Arbitrum Sepolia RPC for LayerZero delivery and gas bridging |
| `AXELAR_POLL_SECS` | Axelar approval polling timeout |
| `BASE_SEPOLIA_RPC_URL` | Base Sepolia RPC for vault, receivers and mint scripts |
| `DEPLOYER_PRIVATE_KEY` | Testnet EVM deployer key for vault and receiver scripts |
| `LZ_WAIT_SECS` | LayerZero delivery wait timeout |
| `PORT` | Local dashboard server port |
| `POSITION_SALT` | Vault position commitment salt for EVM credit scripts |
| `POSITION_SECRET` | Vault position commitment secret for EVM credit scripts |
| `POSITION_VERIFIER_ADDRESS` | Existing position verifier address for EVM deploy scripts |
| `RELAYER_ADDRESS` | CCTP relayer address for EVM deploy scripts |
| `RELAYER_PRIVATE_KEY` | Testnet relayer key for the CCTP mint script |
| `SCRUB_ALERT_WEBHOOK` | Webhook URL for ops alert checks |
| `SCRUB_ARB_RPC_URL` | Arbitrum Sepolia RPC override for CLI code-hash checks |
| `SCRUB_BASE_RPC_URL` | Base Sepolia RPC override for CLI vault and code-hash checks |
| `SCRUB_DEPLOYMENTS` | Path override for the deployments record the CLI reads |
| `SCRUB_HORIZON_URL` | Horizon endpoint override for the CLI |
| `SCRUB_RPC_URL` | Soroban RPC endpoint override for the CLI |
| `SCRUB_SIGNER_PORT` | Local signer service port |
| `SCRUB_SOURCE_ACCOUNT` | Source account override for CLI Stellar calls |
| `SCRUB_TREASURER_KEY` | Path to the treasurer ML-DSA-65 key file for the local signer service |
| `STELLAR_BIN` | Path to the stellar-cli binary |
| `STELLAR_CLI_VERSION` | stellar-cli version pinned in CI (workflow only) |
| `STELLAR_RPC_URL` | Soroban RPC endpoint override for deploy and demo scripts |
| `STELLAR_SECRET` | Testnet Stellar secret for deploy, demo and keepalive (CI secret; keepalive falls back to a friendbot-funded throwaway key) |
| `TARGET_CONTRACT` | Router contract override for the USDC funding script |
| `TRANSFER_USDC` | USDC amount to transfer in the funding script |
| `USDC_ADDRESS` | USDC token address override for EVM deploy scripts |
| `USDC_AMOUNT` | USDC amount wanted by the funding script |
| `VAULT_EVM_ADDRESS` | Destination vault override for the demo route |

## Fees and yield, headline route

| Item | Amount |
|---|---|
| Burned on Stellar | 1.00 USDC |
| CCTP fee (burned minus minted, from `deployments.json`) | 0.06 USDC |
| Minted into the vault | 0.94 USDC |
| Gas payer for the mint | `0xeA144655E1bA19c4d428569266E21a25BFad7835` (Circle forwarding relayer, from the mint transaction) |
| Vault liquid USDC, final read-back | 0 base units (all supplied) |
| Supplied to Aave, aToken balance | 940,000 base units at supply, 1.2472% APR; accrual read back at the 09:04 UTC read-back |

Withdrawal uses a Groth16 ownership proof and a nullifier: the position
commitment hides which depositor owns which position, amounts and hashes
stay public, and no cooldown is recorded in `deployments.json`. Route
lifecycle (requested, signed, burned, CCTP pending via Circle Iris, minted,
credited, supplied) is shown on the dashboard from the same record; resume
means re-checking Iris by burn tx, never re-burning.

## Audit-trail extras

Not part of the settlement claim. The headline route ID (`0x3b5f394f…`) is also dispatched over two messaging rails so an auditor can follow it cross-chain; no tokens move over either rail, CCTP settles the money.

| Extra | Result | Evidence |
|---|---|---|
| Axelar | Headline route ID sent from Stellar, approved AND executed on the Base Sepolia receiver (`executedCount=1`, `lastRouteId=0x3b5f394f…`) | [send](https://stellar.expert/explorer/testnet/tx/c3efcef12624ae4db1f3722b906eb1249a56075af79e3ae4201b5c5bfdb00f06), [approve](https://sepolia.basescan.org/tx/0x420d7912103413ee776d4a4d811bb7ae78286362c6e681495612fa636eee7b8f), [execute](https://sepolia.basescan.org/tx/0xa4ebc6052b05ae0446a5bb371868c2ba80d76629041e190fe3cf0cdc5575dc7f) |
| LayerZero | Headline route ID sent from Stellar through EndpointV2 and delivered to the Arbitrum Sepolia receiver (`receivedCount=1`, delivered message hash is keccak256 of `SCRUB:LAYERZERO:ROUTE:3b5f394f…`) | [send](https://stellar.expert/explorer/testnet/tx/ec07bcc959fcab80fbbe45bc721f3499ff23051ff84efb08a70c9b1d63c4cd3c), [delivery](https://sepolia.arbiscan.io/tx/0xae11556a1360598e0ac82a52d038df827941ea11a2e524d7d41ec6655bef5e0d) |
