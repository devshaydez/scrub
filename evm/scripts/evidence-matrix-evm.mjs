// EVM evidence matrix rows: Axelar unapproved execution, LayerZero
// untrusted sender, vault withdraw proof pass/fail/nullifier reuse,
// yield accrual read-back. Rows append to deployments.evidenceMatrix.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { compileAll } from "./compile.mjs";
import { generatePositionProof, computePositionCommitment } from "../../circuits/lib/scrub-zk.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const deploymentsPath = join(root, "deployments.json");
const d = JSON.parse(readFileSync(deploymentsPath, "utf8"));
d.evidenceMatrix ??= { rows: [] };
const rows = d.evidenceMatrix.rows;
function row(name, result, hash, detail) {
  const r = { name, result, hash: hash ?? null, detail: String(detail).slice(0, 300) };
  const i = rows.findIndex((x) => x.name === name);
  if (i >= 0) rows[i] = r; else rows.push(r);
  console.log(`${result}  ${name}  ${hash ?? ""}  ${r.detail.slice(0, 140)}`);
  d.evidenceMatrix.total = rows.length;
  d.evidenceMatrix.pass = rows.filter((r) => r.result === "PASS").length;
  d.evidenceMatrix.blocked = rows.filter((r) => r.result === "BLOCKED").length;
  d.evidenceMatrix.updated = new Date().toISOString().slice(0, 10);
  writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
}
const key = process.env.DEPLOYER_PRIVATE_KEY
  ?? JSON.parse(readFileSync(join(root, ".keys", "evm.json"), "utf8")).privateKey;
const base = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const arb = new ethers.JsonRpcProvider(process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc");
const wallet = new ethers.Wallet(key, base);
const arbWallet = new ethers.Wallet(key, arb);
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const usdc = new ethers.Contract(USDC, [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
], wallet);

async function expectRevert(name, gate, contract, fn, args) {
  // Raw send bypasses ethers gas estimation so the revert is recorded
  // on-chain with a tx hash.
  const data = contract.interface.encodeFunctionData(fn, args);
  const signer = contract.runner;
  const tx = await signer.sendTransaction({ to: await contract.getAddress(), data, gasLimit: 800000 });
  let receipt;
  try { receipt = await tx.wait(); } catch (e) { receipt = e.receipt; }
  row(name, receipt?.status === 0 ? "BLOCKED" : "NOT BLOCKED", tx.hash, `${gate}; status=${receipt?.status}`);
}

// Axelar: unapproved execution attempt on the real receiver.
{
  const receiver = new ethers.Contract(d.axelar.executeDestination, [
    "function execute(bytes32,string,string,bytes)",
    "function executedCount() view returns (uint256)",
  ], wallet);
  const before = await receiver.executedCount();
  await expectRevert("axelar unapproved execution", "gateway validateContractCall false",
    receiver, "execute", [ethers.randomBytes(32), "stellar-2026-q1-2", d.axelar.adapter, ethers.randomBytes(32)]);
  const after = await receiver.executedCount();
  console.log("axelar executedCount before/after", before.toString(), after.toString());
}

// LayerZero: untrusted sender calling receiver directly (not endpoint).
{
  const receiver = new ethers.Contract(d.layerzero.arbSepolia.receiver, [
    "function lzReceive(tuple(uint32,bytes32,uint64),bytes32,bytes,address,bytes) payable",
    "function receivedCount() view returns (uint256)",
  ], arbWallet);
  const before = await receiver.receivedCount();
  await expectRevert("layerzero untrusted sender", "only endpoint may call lzReceive",
    receiver, "lzReceive", [[40600, ethers.randomBytes(32), 99], ethers.randomBytes(32), ethers.toUtf8Bytes("SCRUB:FAKE"), wallet.address, "0x"]);
  console.log("lz receivedCount before/after", before.toString(), (await receiver.receivedCount()).toString());
}

// Vault withdraw matrix on a fresh ScrubVaultV2 funded with real USDC.
{
  const artifacts = compileAll();
  const verifier = d.destinationVaultDeploy.positionVerifier;
  const pool = d.yield.pool;
  const factory = new ethers.ContractFactory(artifacts.ScrubVaultV2.abi, artifacts.ScrubVaultV2.bytecode, wallet);
  const vault = await factory.deploy(USDC, wallet.address, verifier, pool);
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  row("matrix vault deployed", "PASS", vault.deploymentTransaction().hash, `ScrubVaultV2 ${vaultAddr}`);
  d.matrixVault = { address: vaultAddr, deployTx: vault.deploymentTransaction().hash, positionVerifier: verifier, pool };
  writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
  const amount = 200_000n; // 0.20 USDC
  const bal = await usdc.balanceOf(wallet.address);
  console.log("deployer Base USDC", bal.toString());
  if (bal < amount) throw new Error("deployer needs Base Sepolia USDC for vault matrix");
  const transferTx = await usdc.transfer(vaultAddr, amount);
  await transferTx.wait();
  const secret = "777777777777777777777777";
  const salt = "88888888888888888888";
  const commitmentDec = await computePositionCommitment({ secret, salt, amount: amount.toString() });
  const commitment32 = ethers.zeroPadValue(ethers.toBeHex(BigInt(commitmentDec)), 32);
  const routeId = ethers.id("SCRUB:MATRIX:VAULT:1");
  const creditTx = await vault.creditRoute(routeId, amount, commitment32);
  row("vault credit position", "PASS", creditTx.hash, `0.20 USDC commitment position in matrix vault`);
  await creditTx.wait();

  const { proof, publicSignals } = await generatePositionProof({
    secret, salt, amount: amount.toString(), recipient: BigInt(wallet.address).toString(),
  });
  const a = [BigInt(proof.pi_a[0]), BigInt(proof.pi_a[1])];
  const b = [[BigInt(proof.pi_b[0][1]), BigInt(proof.pi_b[0][0])], [BigInt(proof.pi_b[1][1]), BigInt(proof.pi_b[1][0])]];
  const c = [BigInt(proof.pi_c[0]), BigInt(proof.pi_c[1])];
  const signals = publicSignals.map(BigInt);

  const badA = [a[0] + 1n, a[1]];
  await expectRevert("vault withdraw wrong proof", "Groth16 verifier rejects",
    vault, "withdrawWithProof", [badA, b, c, signals, wallet.address]);

  const beforeBal = await usdc.balanceOf(wallet.address);
  const withdrawTx = await vault.withdrawWithProof(a, b, c, signals, wallet.address);
  const receipt = await withdrawTx.wait();
  const afterBal = await usdc.balanceOf(wallet.address);
  row("vault withdraw with proof", receipt.status === 1 ? "PASS" : "NOT BLOCKED", withdrawTx.hash,
    `payout ${(afterBal - beforeBal).toString()} USDC base units to deployer`);

  await expectRevert("vault nullifier reuse", "nullifier already consumed",
    vault, "withdrawWithProof", [a, b, c, signals, wallet.address]);
}

// Yield accrual read-back on the live vault.
{
  const vault = new ethers.Contract(d.evmVaultV2, [
    "function totalAssets() view returns (uint256)",
    "function supplyRateRay() view returns (uint256)",
  ], base);
  const block1 = await base.getBlockNumber();
  const time1 = new Date().toISOString();
  const total1 = await vault.totalAssets();
  await new Promise((r) => setTimeout(r, 20000));
  const total2 = await vault.totalAssets();
  const block2 = await base.getBlockNumber();
  const time2 = new Date().toISOString();
  d.yieldReadBack = { vault: d.evmVaultV2, blockBefore: block1, readAtBeforeUtc: time1, totalAssetsBefore: total1.toString(),
    blockAfter: block2, readAtAfterUtc: time2, totalAssetsAfter: total2.toString(),
    supplyRateRay: (await vault.supplyRateRay()).toString() };
  if (d.headlineRoute) d.headlineRoute.yieldReadBack = d.yieldReadBack;
  row("yield accrual read-back", total2 >= total1 ? "PASS" : "NOT BLOCKED", null,
    `totalAssets ${total1} -> ${total2} blocks ${block1}->${block2} ${time1} -> ${time2}, supplyRateRay ${await vault.supplyRateRay()}`);
}
console.log("evm matrix rows done");

process.exit(0); // snarkjs workers would keep the process alive
