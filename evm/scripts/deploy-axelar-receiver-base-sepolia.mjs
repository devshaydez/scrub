// Deploy ScrubAxelarReceiver to Base Sepolia against the live Axelar
// gateway, trusting only the Scrub Axelar adapter on Stellar testnet.
// Keys: DEPLOYER_PRIVATE_KEY env, or .keys/evm.json (gitignored).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { compileAll } from "./compile.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const deploymentsPath = join(root, "deployments.json");
const deployments = JSON.parse(readFileSync(deploymentsPath, "utf8"));

const GATEWAY = deployments.axelar.approvedGateway; // Axelar gateway, Base Sepolia
const SOURCE_CHAIN = deployments.axelar.sourceChain;
const SOURCE_ADDRESS = deployments.contracts.axelarAdapter;

const provider = new ethers.JsonRpcProvider(
  process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org",
);
const privateKey =
  process.env.DEPLOYER_PRIVATE_KEY ??
  JSON.parse(readFileSync(join(root, ".keys", "evm.json"), "utf8")).privateKey;
const deployer = new ethers.Wallet(privateKey, provider);
console.log("deployer", deployer.address);
console.log("balance ETH", ethers.formatEther(await provider.getBalance(deployer.address)));

if (deployments.axelar.receiver && !process.argv.includes("--force")) {
  console.log("receiver already deployed", deployments.axelar.receiver);
  process.exit(0);
}

const artifact = compileAll().ScrubAxelarReceiver;
const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, deployer);
const receiver = await factory.deploy(
  GATEWAY,
  ethers.keccak256(ethers.toUtf8Bytes(SOURCE_CHAIN)),
  ethers.keccak256(ethers.toUtf8Bytes(SOURCE_ADDRESS)),
);
await receiver.waitForDeployment();
const address = await receiver.getAddress();
const deployTx = receiver.deploymentTransaction().hash;
console.log("ScrubAxelarReceiver", address, "deploy tx", deployTx);
console.log("gateway", await receiver.gateway(), "executedCount", (await receiver.executedCount()).toString());

const d = JSON.parse(readFileSync(deploymentsPath, "utf8"));
d.axelar = {
  ...d.axelar,
  receiver: address,
  receiverDeployTx: deployTx,
  receiverGateway: GATEWAY,
  receiverTrustedSourceChain: SOURCE_CHAIN,
  receiverTrustedSourceAddress: SOURCE_ADDRESS,
};
writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
console.log("deployments.json updated");
