import * as StellarSdk from "@stellar/stellar-sdk";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const SOURCE="GBTMBBB2IGWTW6MMHTXVNJPUA7LAFHWAM7HM5BNKLU4JULUSRR6YL5EO";
const id="CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4";
const a=await server.getAccount(SOURCE);
const c=new StellarSdk.Contract(id);
const tx=new StellarSdk.TransactionBuilder(a,{fee:"1000000",networkPassphrase:"Test SDF Network ; September 2015"})
 .addOperation(c.call("read_oracle_value", StellarSdk.nativeToScVal("USDC/USD",{type:"string"}))).setTimeout(60).build();
const s=await server.simulateTransaction(tx);
console.log(JSON.stringify(s,(k,v)=>typeof v==="bigint"?v.toString():v,2).slice(0,2000));
