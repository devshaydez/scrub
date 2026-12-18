// Deploy ScrubVault to Base Sepolia.
//
// Reads everything from environment variables; no keys are hardcoded and
// none must ever be committed. Refuses to run when required env is missing.
//
// Required:
//   BASE_SEPOLIA_RPC_URL   e.g. https://sepolia.base.org
//   DEPLOYER_PRIVATE_KEY   testnet key with Base Sepolia faucet ETH
// Optional:
//   RELAYER_ADDRESS            defaults to the deployer (with a warning)
//   POSITION_VERIFIER_ADDRESS  real snarkjs verifier from the circuits
//                              piece; if unset the vault deploys with
//                              verifier = address(0) and proof withdrawals
//                              stay disabled until setVerifier() is called.
//                              This script never deploys the MOCKED verifier.
//   USDC_ADDRESS               defaults to Base Sepolia USDC below.
import { ethers } from "ethers";
import { compileAll } from "./compile.mjs";

const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const BASE_SEPOLIA_CHAIN_ID = 84532n;

function requireEnv() {
  const missing = [];
  if (!process.env.BASE_SEPOLIA_RPC_URL) missing.push("BASE_SEPOLIA_RPC_URL (e.g. https://sepolia.base.org)");
  if (!process.env.DEPLOYER_PRIVATE_KEY) missing.push("DEPLOYER_PRIVATE_KEY (testnet key with Base Sepolia faucet ETH)");
  if (missing.length > 0) {
    console.error("Refusing to deploy: missing required environment variable(s):");
    for (const m of missing) console.error(`  - ${m}`);
    console.error("Set them in your shell or a local .env (never commit keys), then re-run:");
    console.error("  BASE_SEPOLIA_RPC_URL=https://sepolia.base.org DEPLOYER_PRIVATE_KEY=<testnet-key> npm run deploy:base-sepolia");
    process.exit(1);
  }
}

async function main() {
  requireEnv();

  const provider = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL);
  const network = await provider.getNetwork();
  if (network.chainId !== BASE_SEPOLIA_CHAIN_ID) {
    console.error(`Refusing to deploy: RPC chainId is ${network.chainId}, expected Base Sepolia ${BASE_SEPOLIA_CHAIN_ID}.`);
    process.exit(1);
  }

  const deployer = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  const usdc = process.env.USDC_ADDRESS ?? BASE_SEPOLIA_USDC;
  const relayer = process.env.RELAYER_ADDRESS ?? deployer.address;
  const verifier = process.env.POSITION_VERIFIER_ADDRESS ?? ethers.ZeroAddress;

  if (!process.env.RELAYER_ADDRESS) {
    console.warn("WARNING: RELAYER_ADDRESS not set; using deployer as relayer. Set a dedicated relayer with setRelayer() before real routes.");
  }
  if (!process.env.POSITION_VERIFIER_ADDRESS) {
    console.warn("WARNING: POSITION_VERIFIER_ADDRESS not set; deploying with verifier = address(0).");
    console.warn("         withdrawWithProof will revert until the real snarkjs verifier is set via setVerifier().");
    console.warn("         The MOCKED verifier is never deployed by this script.");
  }

  const balance = await provider.getBalance(deployer.address);
  console.log(`Deployer:  ${deployer.address} (balance ${ethers.formatEther(balance)} ETH)`);
  console.log(`USDC:      ${usdc}`);
  console.log(`Relayer:   ${relayer}`);
  console.log(`Verifier:  ${verifier}`);
  if (balance === 0n) {
    console.error("Refusing to deploy: deployer has 0 ETH on Base Sepolia. Fund it from a faucet first.");
    process.exit(1);
  }

  const { ScrubVault } = compileAll();
  const factory = new ethers.ContractFactory(ScrubVault.abi, ScrubVault.bytecode, deployer);
  const vault = await factory.deploy(usdc, relayer, verifier);
  const deployTx = vault.deploymentTransaction();
  console.log(`Deploy tx: ${deployTx.hash}`);
  await vault.waitForDeployment();
  const address = await vault.getAddress();
  const receipt = await provider.getTransactionReceipt(deployTx.hash);

  console.log("");
  console.log(`ScrubVault deployed: ${address}`);
  console.log(`Deploy tx hash:          ${deployTx.hash} (block ${receipt.blockNumber}, status ${receipt.status})`);
  console.log(`mintRecipient (bytes32): ${ethers.zeroPadValue(address, 32)}`);
  console.log("Use the mintRecipient bytes32 above as the CCTP mintRecipient on the Stellar burn");
  console.log("so minted USDC lands in the vault; the relayer then calls creditRoute().");
  console.log("Yield in this vault is simulated (operator-funded via accrueSimulatedYield).");
}

main().catch((err) => {
  console.error("Deploy failed:", err.shortMessage ?? err.message ?? err);
  process.exit(1);
});
