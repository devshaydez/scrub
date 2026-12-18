// Bridge 0.005 Base Sepolia ETH to Arbitrum Sepolia via Across testnet
// so the LayerZero receiver can be deployed where a receive library for
// Stellar testnet EID 40600 exists. Free testnet only, no faucet needed.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const deploymentsPath = join(root, "deployments.json");
const INPUT_TOKEN = "0x4200000000000000000000000000000000000006"; // WETH Base Sepolia
const OUTPUT_TOKEN = "0x980B62Da83eFf3D4576C647993b0c1D7faf17c73"; // WETH Arb Sepolia
const AMOUNT = 5_000_000_000_000_000n; // 0.005 ETH

const base = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const arb = new ethers.JsonRpcProvider(process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc");
const privateKey =
  process.env.DEPLOYER_PRIVATE_KEY ??
  JSON.parse(readFileSync(join(root, ".keys", "evm.json"), "utf8")).privateKey;
const deployer = new ethers.Wallet(privateKey, base);
console.log("deployer", deployer.address);
console.log("base ETH", ethers.formatEther(await base.getBalance(deployer.address)));
console.log("arb ETH before", ethers.formatEther(await arb.getBalance(deployer.address)));

const quoteRes = await fetch(
  `https://testnet.across.to/api/suggested-fees?inputToken=${INPUT_TOKEN}&outputToken=${OUTPUT_TOKEN}` +
    `&originChainId=84532&destinationChainId=421614&amount=${AMOUNT}`,
);
const quote = await quoteRes.json();
if (!quoteRes.ok || quote.isAmountTooLow) throw new Error(`quote failed: ${JSON.stringify(quote).slice(0, 300)}`);
console.log("quote output", quote.outputAmount, "spokePool", quote.spokePoolAddress, "fillDeadline", quote.fillDeadline);

const spoke = new ethers.Contract(
  quote.spokePoolAddress,
  ["function depositV3(address depositor,address recipient,address inputToken,address outputToken,uint256 inputAmount,uint256 outputAmount,uint256 destinationChainId,address exclusiveRelayer,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityDeadline,bytes message) payable"],
  deployer,
);
const tx = await spoke.depositV3(
  deployer.address, deployer.address, INPUT_TOKEN, OUTPUT_TOKEN,
  AMOUNT, BigInt(quote.outputAmount), 421614,
  quote.exclusiveRelayer, Number(quote.timestamp), Number(quote.fillDeadline),
  Number(quote.exclusivityDeadline), "0x",
  { value: AMOUNT },
);
console.log("deposit tx", tx.hash);
const receipt = await tx.wait();
console.log("deposit mined block", receipt.blockNumber, "status", receipt.status);

for (let waited = 0; waited <= 300; waited += 15) {
  const bal = await arb.getBalance(deployer.address);
  const weth = new ethers.Contract(OUTPUT_TOKEN, ["function balanceOf(address) view returns (uint256)"], arb);
  const wbal = await weth.balanceOf(deployer.address);
  console.log(`+${waited}s arb ETH ${ethers.formatEther(bal)} WETH ${ethers.formatEther(wbal)}`);
  if (bal > 0n || wbal > 0n) {
    const d = JSON.parse(readFileSync(deploymentsPath, "utf8"));
    d.layerzero = {
      ...d.layerzero,
      gasBridge: {
        via: "Across testnet", from: "base-sepolia", to: "arbitrum-sepolia",
        depositTx: tx.hash, inputEth: "0.005",
        arbEthAfter: ethers.formatEther(bal), arbWethAfter: ethers.formatEther(wbal),
      },
    };
    writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
    console.log("BRIDGED");
    process.exit(0);
  }
  if (waited < 300) await new Promise((r) => setTimeout(r, 15_000));
}
console.log("not filled within 300s");
process.exit(2);
