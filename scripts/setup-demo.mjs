// One-time hosted-demo setup: separate demo EVM wallet + vault, funded with
// a little Base Sepolia ETH from the operator wallet, then a prefunded
// sandbox router via live-route.mjs SAVE_DEMO. Secrets land in .keys/demo.json
// (gitignored); copy them into the hosting env, never commit them.
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { ethers } from "ethers";
import { ROOT } from "./lib.mjs";
import { compileAll } from "../evm/scripts/compile.mjs";

const provider = new ethers.JsonRpcProvider("https://sepolia.base.org");
const operator = new ethers.Wallet(
  JSON.parse(fs.readFileSync(path.join(ROOT, ".keys/evm.json"), "utf8")).privateKey, provider);
const demo = ethers.Wallet.createRandom().connect(provider);
console.log("demo evm wallet", demo.address, "operator", operator.address,
  "operator ETH", ethers.formatEther(await provider.getBalance(operator.address)));
const fund = await operator.sendTransaction({ to: demo.address, value: ethers.parseEther("0.0015") });
await fund.wait();
console.log("funded demo wallet", fund.hash);

const artifacts = compileAll();
async function deploy(name, args) {
  const f = new ethers.ContractFactory(artifacts[name].abi, artifacts[name].bytecode, demo);
  const c = await f.deploy(...args);
  const r = await c.deploymentTransaction().wait();
  console.log(name, await c.getAddress(), r.hash);
  return c.getAddress();
}
const verifier = await deploy("ScrubPositionVerifier", []);
const vault = await deploy("ScrubVaultV2", [
  "0x036CbD53842c5426634e7929541eC2318f3dCF7e", demo.address, verifier,
  "0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b",
]);

const run = spawnSync("node", ["scripts/live-route.mjs"], {
  cwd: ROOT, stdio: "inherit",
  env: { ...process.env, SAVE_DEMO: "1", DEMO_VAULT: vault,
    ATTEST_TTL_SECS: "2592000", BUY_USDC: "6", FUND_STROOPS: "50000000" },
});
if (run.status !== 0) throw new Error("live-route SAVE_DEMO failed");
const rec = JSON.parse(fs.readFileSync(path.join(ROOT, ".keys/demo.json"), "utf8"));
rec.evmPrivateKey = demo.privateKey;
rec.evmAddress = demo.address;
fs.writeFileSync(path.join(ROOT, ".keys/demo.json"), JSON.stringify(rec, null, 2), { mode: 0o600 });
console.log("demo ready router", rec.router, "vault", vault);

// Break-it depeg sandbox: demo-owned test router wired to the labeled
// 0.95 test peg reader, same demo attestors/treasurer/vault.
const depeg = spawnSync("node", ["scripts/setup-demo-depeg.mjs"], {
  cwd: ROOT, stdio: "inherit", env: { ...process.env },
});
if (depeg.status !== 0) throw new Error("setup-demo-depeg failed");
const final = JSON.parse(fs.readFileSync(path.join(ROOT, ".keys/demo.json"), "utf8"));
console.log("demo + break-it ready. Hosting env to set (values in .keys/demo.json):");
console.log("  DEMO_STELLAR_SECRET=stellarSecret DEMO_TREASURER_SK=treasurerSecretHex");
console.log("  DEMO_EVM_KEY=evmPrivateKey DEMO_ROUTER=router");
console.log("  DEMO_ATTESTATION_ID=attestationId DEMO_VAULT=vault");
console.log("  DEMO_ATTESTOR1_SK=attestor1SecretHex DEMO_ATTESTOR2_SK=attestor2SecretHex");
console.log("  DEMO_TEST_ROUTER=testRouter DEMO_TEST_ATTESTATION_ID=testAttestationId");
console.log("  DEMO_ATTEST_FOOTPRINT=attestFootprint DEMO_ROUTE_FOOTPRINT=routeFootprint (JSON)");
console.log("testRouter", final.testRouter);
