import fs from "fs";
import path from "path";
import { ethers } from "ethers";
import { ROOT } from "./lib.mjs";
const d = JSON.parse(fs.readFileSync(path.join(ROOT, "deployments.json"), "utf8"));
const burn = d.txs.cctpBurn;
const url = `https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${burn}`;
for (let i = 0; i < 30; i++) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  const m = j.messages?.[0];
  console.log(new Date().toISOString(), r.status, m ? `status=${m.status} eventNonce=${m.eventNonce}` : JSON.stringify(j).slice(0, 200));
  if (m?.status === "complete") {
    d.cctp = { burnTx: burn, attestationStatus: m.status, eventNonce: m.eventNonce, message: m.message, attestation: m.attestation };
    fs.writeFileSync(path.join(ROOT, "deployments.json"), JSON.stringify(d, null, 2));
    break;
  }
  await new Promise((res) => setTimeout(res, 20000));
}
const provider = new ethers.JsonRpcProvider("https://sepolia.base.org");
const usdc = new ethers.Contract("0x036CbD53842c5426634e7929541eC2318f3dCF7e", ["function balanceOf(address) view returns (uint256)"], provider);
console.log("Base Sepolia USDC balance of", d.evmVault, (await usdc.balanceOf(d.evmVault)).toString(), "(6 decimals)");
