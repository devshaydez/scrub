// Credit the peg-gate route mint in ScrubVaultV2 and supply to Aave.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const deploymentsPath = join(root, "deployments.json");
const d = JSON.parse(readFileSync(deploymentsPath, "utf8"));
const provider = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const key = process.env.DEPLOYER_PRIVATE_KEY
  ?? JSON.parse(readFileSync(join(root, ".keys", "evm.json"), "utf8")).privateKey;
const wallet = new ethers.Wallet(key, provider);
const vault = new ethers.Contract(d.evmVaultV2, [
  "function creditRoute(bytes32 routeId,uint256 amount,bytes32 commitment)",
  "function supplyToAave(uint256 amount)",
  "function totalAssets() view returns (uint256)",
  "function creditedRoutes(bytes32) view returns (bool)",
], wallet);
const routeId = "0x" + d.routeId;
const amount = 940_000n; // 0.94 USDC minted (1.00 burned, forwarding fee)
const commitment = "0x" + (d.pegGate.commitment ?? "168e5b7d150f4c6843c7c09d7c89e831729491aa3820c8bed68a4cc20fcfd17a");
if (!(await vault.creditedRoutes(routeId))) {
  const tx = await vault.creditRoute(routeId, amount, commitment);
  console.log("creditRoute tx", tx.hash, "status", (await tx.wait()).status);
  d.pegGate.creditTx = tx.hash;
}
const supplyTx = await vault.supplyToAave(amount);
console.log("supplyToAave tx", supplyTx.hash, "status", (await supplyTx.wait()).status);
d.pegGate.supplyTx = supplyTx.hash;
d.pegGate.mintTx = "0xa0e72015a2994eee72b5ecec2abacda18ce950a58060b7e8874732df33123729";
d.pegGate.attestTx = d.txs.attest;
d.pegGate.burnTx = d.txs.cctpBurn;
d.pegGate.routeId = d.routeId;
d.pegGate.attestationId = d.attestationId;
console.log("totalAssets", (await vault.totalAssets()).toString());
writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
