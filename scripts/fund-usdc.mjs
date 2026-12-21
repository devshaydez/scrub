// Fund the router with testnet USDC without the Circle faucet (captcha, no API):
// add USDC trustline to deployer, path-payment XLM -> USDC on the testnet SDEX,
// then SAC-transfer USDC to the router contract.
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ROOT, getDeployer, invoke, scAddress, scI128, PASSPHRASE } from "./lib.mjs";

const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const deployer = await getDeployer();
const deployments = JSON.parse(fs.readFileSync(path.join(ROOT, "deployments.json"), "utf8"));
const router = process.env.TARGET_CONTRACT || deployments.contracts.router;
const usdc = new StellarSdk.Asset("USDC", USDC_ISSUER);

async function classicTx(ops, label) {
  const account = await horizon.loadAccount(deployer.publicKey());
  let builder = new StellarSdk.TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: PASSPHRASE,
  });
  for (const op of ops) builder = builder.addOperation(op);
  const tx = builder.setTimeout(120).build();
  tx.sign(deployer);
  const res = await horizon.submitTransaction(tx);
  console.log(label, "tx", res.hash);
  return res.hash;
}

const account = await horizon.loadAccount(deployer.publicKey());
const hasTrust = account.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER);
if (!hasTrust) {
  deployments.txs.usdc_trustline = await classicTx(
    [StellarSdk.Operation.changeTrust({ asset: usdc })],
    "add USDC trustline"
  );
} else {
  console.log("USDC trustline already present");
}

const wantUsdc = process.env.USDC_AMOUNT || "5";
const transferUsdc = process.env.TRANSFER_USDC || wantUsdc;
deployments.txs.usdc_swap = await classicTx(
  [
    StellarSdk.Operation.pathPaymentStrictReceive({
      sendAsset: StellarSdk.Asset.native(),
      sendMax: "500",
      destination: deployer.publicKey(),
      destAsset: usdc,
      destAmount: wantUsdc,
      path: [],
    }),
  ],
  `path payment XLM -> ${wantUsdc} USDC (SDEX)`
);

const after = await horizon.loadAccount(deployer.publicKey());
console.log("balances", after.balances.map((b) => `${b.asset_code || "XLM"} ${b.balance}`));

const transferStroops = BigInt(Math.round(Number(transferUsdc) * 1e7));
const r = await invoke(
  deployer, USDC_SAC, "transfer",
  [scAddress(deployer.publicKey()), scAddress(router), scI128(transferStroops)],
  `SAC transfer ${transferUsdc} USDC deployer -> ${router}`
);
deployments.txs.fund_router_usdc = r.hash;
if (router === deployments.contracts.router) {
  deployments.headlineRoute ??= {};
  deployments.headlineRoute.funding = {
    swapTx: deployments.txs.usdc_swap, transferTx: r.hash,
    amountUsdc: transferUsdc,
    source: "SDEX path payment XLM -> USDC, SAC transfer deployer -> router",
  };
}
fs.writeFileSync(path.join(ROOT, "deployments.json"), JSON.stringify(deployments, null, 2) + "\n");
console.log("funded", router, "with", transferUsdc, "USDC");
