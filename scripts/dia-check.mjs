import * as StellarSdk from "@stellar/stellar-sdk";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const id="CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4";
const key = StellarSdk.xdr.LedgerKey.contractData(new StellarSdk.xdr.LedgerKeyContractData({
  contract: new StellarSdk.Address(id).toScAddress(),
  key: StellarSdk.xdr.ScVal.scvLedgerKeyContractInstance(),
  durability: StellarSdk.xdr.ContractDataDurability.persistent,
}));
const r = await server.getLedgerEntries(key);
console.log("entries", r.entries?.length, "latestLedger", r.latestLedger);
for (const e of r.entries||[]) console.log("liveUntil", e.liveUntilLedgerSeq, "key", e.key.toXDR("base64").slice(0,60));
