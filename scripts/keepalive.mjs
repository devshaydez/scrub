// Extend TTL of every Stellar contract in deployments.json to network max.
// Usage: node scripts/keepalive.mjs [--dry-run]
import fs from "fs"; import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ROOT, server, getDeployer, submitTx, PASSPHRASE } from "./lib.mjs";
const d = JSON.parse(fs.readFileSync(path.join(ROOT,"deployments.json"),"utf8"));
const ids = Object.entries(d.contracts||{}).filter(([,v])=>typeof v==="string"&&v.startsWith("C"));
const dry = process.argv.includes("--dry-run");
function instanceKey(id){ return StellarSdk.xdr.LedgerKey.contractData(new StellarSdk.xdr.LedgerKeyContractData({
  contract: new StellarSdk.Address(id).toScAddress(),
  key: StellarSdk.xdr.ScVal.scvLedgerKeyContractInstance(),
  durability: StellarSdk.xdr.ContractDataDurability.persistent })); }
async function readTtls(){
  const res = await server.getLedgerEntries(...ids.map(([,id])=>instanceKey(id)));
  const map = {};
  (res.entries||[]).forEach((e,i)=>{ if(ids[i]) map[ids[i][1]] = e.liveUntilLedgerSeq; });
  return { latest: res.latestLedger, map };
}
const before = await readTtls();
console.log("latestLedger", before.latest);
for (const [name,id] of ids) console.log(name, id, "liveUntil", before.map[id] ?? "not found");
if (!dry) {
  const deployer = await getDeployer();
  // extendFootprintTtl with max extension; footprint from simulation of a
  // restore/extend op needs readWrite keys: use SorobanDataBuilder.
  for (const [name,id] of ids) {
    const account = await server.getAccount(deployer.publicKey());
    const sorobanData = new StellarSdk.SorobanDataBuilder().setReadOnly([instanceKey(id)]).build();
    let tx = new StellarSdk.TransactionBuilder(account,{fee:"10000000",networkPassphrase:PASSPHRASE,sorobanData})
      .addOperation(StellarSdk.Operation.extendFootprintTtl({extendTo: 535679}))
      .setTimeout(120).build();
    const sim = await server.simulateTransaction(tx);
    if (StellarSdk.rpc.Api.isSimulationError(sim)) { console.log(name,"extend sim error",sim.error); continue; }
    tx = StellarSdk.rpc.assembleTransaction(tx,sim).build(); tx.sign(deployer);
    const sent = await server.sendTransaction(tx);
    let r = await server.getTransaction(sent.hash);
    while(r.status==="NOT_FOUND"){ await new Promise(s=>setTimeout(s,2000)); r=await server.getTransaction(sent.hash); }
    console.log(name,"extend tx",sent.hash,r.status);
  }
  const after = await readTtls();
  console.log("after latestLedger", after.latest);
  for (const [name,id] of ids) console.log(name, id, "liveUntil", before.map[id], "->", after.map[id]);
}
