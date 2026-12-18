// Deploy ScrubPositionVerifier + ScrubVault to Base Sepolia and credit the
// real CCTP route recorded in ../../deployments.json.
//
// Why this exists: the CCTP mint landed in an EOA placeholder
// (deployments.json evmVault) because no free Base Sepolia ETH was
// available at build time. Once that EOA holds any Base Sepolia ETH
// (one free faucet claim is enough), this script does the whole
// destination leg in one run:
//   1. deploy the real snarkjs Groth16 position verifier
//   2. deploy ScrubVault(usdc, relayer = deployer, verifier)
//   3. transfer the minted USDC from the deployer EOA into the vault
//      (the mint recipient was the EOA, not the vault; this transfer is
//      the honest catch-up step and is recorded as such)
//   4. creditRoute(realRouteId, mintedAmount, positionCommitment)
//   5. read back position, creditedRoutes, totalAssets, share balance
//
// Keys come from the environment only. Never commit a key.
// Required:
//   DEPLOYER_PRIVATE_KEY   testnet key for the EOA holding the minted USDC
// Optional:
//   BASE_SEPOLIA_RPC_URL   default https://sepolia.base.org
//   POSITION_SECRET / POSITION_SALT
//                          position commitment inputs; defaults are the
//                          public test values from evm/test/real-verifier.test.mjs
//                          (test position only, secret is public in this repo)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { compileAll } from "./compile.mjs";
import { computePositionCommitment } from "../../circuits/lib/scrub-zk.mjs";

const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const BASE_SEPOLIA_CHAIN_ID = 84532n;
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

async function main() {
  if (!process.env.DEPLOYER_PRIVATE_KEY) {
    console.error("Refusing: DEPLOYER_PRIVATE_KEY env var is required (testnet key only, never commit it).");
    process.exit(1);
  }
  const deployments = JSON.parse(readFileSync(join(root, "deployments.json"), "utf8"));
  const routeId = "0x" + deployments.routeId;
  const amount = BigInt(deployments.cctpMintedUsdc6dec);

  const provider = new ethers.JsonRpcProvider(
    process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org",
  );
  const network = await provider.getNetwork();
  if (network.chainId !== BASE_SEPOLIA_CHAIN_ID) {
    console.error(`Refusing: RPC chainId ${network.chainId}, expected Base Sepolia ${BASE_SEPOLIA_CHAIN_ID}.`);
    process.exit(1);
  }
  const deployer = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  const eth = await provider.getBalance(deployer.address);
  console.log(`Deployer: ${deployer.address} balance ${ethers.formatEther(eth)} ETH`);
  if (eth === 0n) {
    console.error("Refusing: deployer has 0 Base Sepolia ETH.");
    console.error("Fund it with one free claim, e.g. https://faucet.terrawallet.us/base-sepolia");
    console.error(`paste ${deployer.address}, pass the Cloudflare check, tap Send (0.002 ETH), then re-run.`);
    process.exit(1);
  }

  const usdc = new ethers.Contract(
    BASE_SEPOLIA_USDC,
    [
      "function balanceOf(address) view returns (uint256)",
      "function transfer(address,uint256) returns (bool)",
    ],
    deployer,
  );
  const usdcBalance = await usdc.balanceOf(deployer.address);
  console.log(`USDC in deployer EOA: ${ethers.formatUnits(usdcBalance, 6)} (route amount ${ethers.formatUnits(amount, 6)})`);
  if (usdcBalance < amount) {
    console.error("Refusing: deployer USDC below the minted route amount; credit would not be backed.");
    process.exit(1);
  }

  const artifacts = compileAll();
  const deploy = async (name, ...args) => {
    const a = artifacts[name];
    const c = await new ethers.ContractFactory(a.abi, a.bytecode, deployer).deploy(...args);
    const tx = c.deploymentTransaction();
    await c.waitForDeployment();
    const receipt = await provider.getTransactionReceipt(tx.hash);
    console.log(`${name}: ${await c.getAddress()} tx ${tx.hash} block ${receipt.blockNumber} status ${receipt.status}`);
    return { contract: c, address: await c.getAddress(), txHash: tx.hash };
  };

  const verifier = await deploy("ScrubPositionVerifier");
  const vault = await deploy("ScrubVault", BASE_SEPOLIA_USDC, deployer.address, verifier.address);

  const transferTx = await usdc.transfer(vault.address, amount);
  const transferReceipt = await transferTx.wait();
  console.log(`USDC EOA -> vault: ${ethers.formatUnits(amount, 6)} tx ${transferTx.hash} status ${transferReceipt.status}`);

  const commitment = await computePositionCommitment({
    secret: process.env.POSITION_SECRET ?? "424242424242424242424242",
    amount: amount.toString(),
    salt: process.env.POSITION_SALT ?? "98765432109876543210",
  });
  const commitment32 = ethers.zeroPadValue(ethers.toBeHex(BigInt(commitment)), 32);
  const creditTx = await vault.contract.creditRoute(routeId, amount, commitment32);
  const creditReceipt = await creditTx.wait();
  console.log(`creditRoute(${routeId}, ${amount}, ${commitment32}) tx ${creditTx.hash} status ${creditReceipt.status}`);

  const position = await vault.contract.positions(commitment32);
  const credited = await vault.contract.creditedRoutes(routeId);
  const totalAssets = await vault.contract.totalAssets();
  const vaultShares = await vault.contract.balanceOf(vault.address);
  const vaultUsdc = await usdc.balanceOf(vault.address);
  console.log(`position principal=${position.principal} shares=${position.shares} active=${position.active}`);
  console.log(`creditedRoutes=${credited} totalAssets=${totalAssets} vaultShares=${vaultShares} vaultUSDC=${vaultUsdc}`);
  if (!credited || !position.active || totalAssets !== amount || vaultUsdc < amount) {
    console.error("Verification read-back FAILED; do not record this as proven.");
    process.exit(1);
  }

  const record = {
    network: "base-sepolia",
    chainId: 84532,
    positionVerifier: verifier.address,
    positionVerifierDeployTx: verifier.txHash,
    vault: vault.address,
    vaultDeployTx: vault.txHash,
    usdcTransferTx: transferTx.hash,
    creditRouteTx: creditTx.hash,
    routeId,
    amountUsdc6dec: amount.toString(),
    commitment: commitment32,
    relayer: deployer.address,
    note: "CCTP mint landed in deployer EOA placeholder; USDC transferred EOA -> vault before creditRoute. Yield simulated.",
  };
  const out = join(root, "evm", "deployment-base-sepolia.json");
  writeFileSync(out, JSON.stringify(record, null, 2) + "\n");
  console.log(`Wrote ${out}`);
  console.log("Now update deployments.json, STATUS.md and README.md with these hashes, then commit.");
}

main().catch((err) => {
  console.error("Failed:", err.shortMessage ?? err.message ?? err);
  process.exit(1);
});
