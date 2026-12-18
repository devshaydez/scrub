import * as StellarSdk from "@stellar/stellar-sdk";
import { getDeployer, PASSPHRASE } from "./lib.mjs";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const deployer = await getDeployer();
const account = await server.getAccount(deployer.publicKey());
for (const [name, id, fn, args] of [
  ["DIA", "CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4", "read_oracle_value", [StellarSdk.xdr.ScVal.scvString("BTC/USD")]],
  ["Band", "CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF", "get_reference_data", [StellarSdk.xdr.ScVal.scvString("BTC"), StellarSdk.xdr.ScVal.scvString("USD")]],
]) {
  const contract = new StellarSdk.Contract(id);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: "1000000", networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(fn, ...args)).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  console.log(name, "isError", StellarSdk.rpc.Api.isSimulationError(sim));
  console.log(name, "error", sim.error || null);
  console.log(name, "restorePreamble", sim.restorePreamble ? {
    minResourceFee: sim.restorePreamble.minResourceFee,
    transactionData: sim.restorePreamble.transactionData?.toXDR("base64")?.slice(0, 120),
  } : null);
  const td = sim.transactionData?.build();
  console.log(name, "footprint readOnly", td?.resources?.().footprint?.().readOnly?.().length,
    "readWrite", td?.resources?.().footprint?.().readWrite?.().length);
  // Direct ledger entry lookup for instance
  const key = StellarSdk.xdr.LedgerKey.contractData(new StellarSdk.xdr.LedgerKeyContractData({
    contract: new StellarSdk.Address(id).toScAddress(),
    key: StellarSdk.xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: StellarSdk.xdr.ContractDataDurability.persistent,
  }));
  const r = await server.getLedgerEntries(key);
  console.log(name, "instance entries", r.entries?.length, "latestLedger", r.latestLedger);
}
