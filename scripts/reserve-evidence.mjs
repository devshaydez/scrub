// Reserve-shortfall evidence: drain the Circle USDC
// reserve account below max_total_amount x min_ratio, submit a route
// against the headline attestation and record the ReserveShortfall #34
// failed tx, then refill. Passing route is the headline burn itself.
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, PASSPHRASE, getDeployer, reserveKey, ensureReserveToken,
  invokeExpectFail, simulate, simulateRaw, scAddress, scBytes, scU32, scU64, scI128, scStruct,
} from "./lib.mjs";
import { routeMessage } from "./messages.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const save = () => fs.writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
const deployer = await getDeployer();
const reserveAccount = reserveKey();
const reserve = await ensureReserveToken(deployer, reserveAccount);
d.reserveCheck = { ...reserve, ...(d.reserveCheck?.evidence ? { evidence: d.reserveCheck.evidence } : {}) };
save();

const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const asset = new StellarSdk.Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
async function classic(source, destination, amount, label) {
  const account = await horizon.loadAccount(source.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, { fee: "100000", networkPassphrase: PASSPHRASE })
    .addOperation(StellarSdk.Operation.payment({ destination, asset, amount }))
    .setTimeout(120).build();
  tx.sign(source);
  const res = await horizon.submitTransaction(tx);
  console.log(label, res.hash);
  return res.hash;
}
const balance = async () => {
  const sim = await simulate(reserve.tokenId, "balance", [scAddress(reserve.account)], deployer.publicKey());
  if (sim.error) throw new Error(sim.error);
  return BigInt(sim.value);
};

let before = await balance();
if (before < 200000000n) {
  const topRaw = 200000000n - before;
  const top = `${topRaw / 10000000n}.${String(topRaw % 10000000n).padStart(7, "0")}`;
  await classic(deployer, reserve.account, top, "top up reserve before evidence");
  before = await balance();
}
console.log("reserve balance before", before.toString());
// Leave 0.0001000 USDC, far below required cap 10 USDC x 150%.
const H = d.headlineRoute;
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(d.evmVaultV2.slice(2), "hex")]);
const attestationId = Buffer.from(d.attestationId || H.attestationId, "hex");
let nonce = 50;
while ((await simulate(d.contracts.router, "nonce_used", [scU64(nonce)], deployer.publicKey())).value) nonce++;
const expiry = Math.floor(Date.now() / 1000) + 1800;
const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const msg = routeMessage(d.contracts.router, 10_000_000, 6, vault32, nonce, expiry, attestationId);
const sig = ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex"));
const args = [scBytes(attestationId),
  scStruct({ amount: scI128(10_000_000), dest_domain: scU32(6), vault: scBytes(vault32),
    nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(0) }),
  scBytes(Buffer.from(sig))];
const footprint = await simulateRaw(deployer, d.contracts.router, "route", args);
if (footprint.error) throw new Error("funded route simulation failed: " + footprint.error);
const drainRaw = before - 1000n;
const drainAmount = `${drainRaw / 10000000n}.${String(drainRaw % 10000000n).padStart(7, "0")}`;
const drainTx = await classic(reserveAccount, deployer.publicKey(), drainAmount, "drain reserve below requirement");
console.log("reserve balance drained", (await balance()).toString());

const blocked = await invokeExpectFail(deployer, d.contracts.router, "route", args,
  "reserve shortfall route (expect ReserveShortfall #34)", footprint);
console.log("blocked", JSON.stringify(blocked));
if (!String(blocked.simError).includes("#34")) throw new Error("expected ReserveShortfall #34, got " + blocked.simError);

const refillTx = await classic(deployer, reserve.account, drainAmount, "refill reserve account");
const after = await balance();
console.log("reserve balance refilled", after.toString());

d.reserveCheck.evidence = {
  requiredUsdStroops: "150000000",
  requiredNote: "max_total_amount 100000000 stroops (10 USDC) x min_ratio 15000 bps",
  balanceBefore: before.toString(), balanceDrained: "1000", balanceAfter: after.toString(),
  drainTx, blockedTx: blocked.hash, blockedStatus: blocked.status,
  blockedError: "ReserveShortfall #34", refillTx,
  passingTx: H.burnTx,
  note: "reserves moved after attestation block the route; headline burn passed with reserve funded",
};
const rows = d.evidenceMatrix.rows;
const row = { name: "reserve shortfall", result: "BLOCKED", hash: blocked.hash,
  detail: "reserve account drained below cap x ratio after attestation; route refused ReserveShortfall #34, refill recorded" };
const i = rows.findIndex((x) => x.name === row.name);
if (i >= 0) rows[i] = row; else rows.push(row);
d.evidenceMatrix.total = rows.length;
d.evidenceMatrix.pass = rows.filter((r) => r.result === "PASS").length;
d.evidenceMatrix.blocked = rows.filter((r) => r.result === "BLOCKED").length;
save();
console.log("reserve evidence recorded", blocked.hash);
