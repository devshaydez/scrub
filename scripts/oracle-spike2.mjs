import * as StellarSdk from "@stellar/stellar-sdk";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const SOURCE="GBTMBBB2IGWTW6MMHTXVNJPUA7LAFHWAM7HM5BNKLU4JULUSRR6YL5EO";
async function sim(id,fn,args){const a=await server.getAccount(SOURCE);const c=new StellarSdk.Contract(id);
const tx=new StellarSdk.TransactionBuilder(a,{fee:"1000000",networkPassphrase:"Test SDF Network ; September 2015"}).addOperation(c.call(fn,...args)).setTimeout(60).build();
const s=await server.simulateTransaction(tx);
if(StellarSdk.rpc.Api.isSimulationError(s)) return {error:s.error};
return {value:StellarSdk.scValToNative(s.result.retval),cpu:s.cost?.cpuInsns};}
const str=s=>StellarSdk.nativeToScVal(s,{type:"string"});
const vecStr=a=>StellarSdk.xdr.ScVal.scvVec(a.map(str));
console.log("redstone USDC",JSON.stringify(await sim("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3","read_price_data",[vecStr(["USDC"])]),(_,v)=>typeof v==="bigint"?v.toString():v));
console.log("redstone XLM ts",JSON.stringify(await sim("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3","read_timestamp",[str("XLM")]),(_,v)=>typeof v==="bigint"?v.toString():v));
console.log("dia USDC/USD",JSON.stringify(await sim("CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4","read_oracle_value",[str("USDC/USD")]),(_,v)=>typeof v==="bigint"?v.toString():v));
try{const i=await server.getContractInstance("CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4");console.log("dia instance ok",JSON.stringify(i).slice(0,300));}catch(e){console.log("dia instance ERR",e.message);}
