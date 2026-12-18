import * as StellarSdk from "@stellar/stellar-sdk";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const SOURCE="GBTMBBB2IGWTW6MMHTXVNJPUA7LAFHWAM7HM5BNKLU4JULUSRR6YL5EO";
async function sim(id,fn,args){const a=await server.getAccount(SOURCE);const c=new StellarSdk.Contract(id);
const tx=new StellarSdk.TransactionBuilder(a,{fee:"1000000",networkPassphrase:"Test SDF Network ; September 2015"}).addOperation(c.call(fn,...args)).setTimeout(60).build();
const s=await server.simulateTransaction(tx);
if(StellarSdk.rpc.Api.isSimulationError(s)) return {error:s.error};
return StellarSdk.scValToNative(s.result.retval);}
const str=s=>StellarSdk.nativeToScVal(s,{type:"string"});
const vecStr=a=>StellarSdk.xdr.ScVal.scvVec(a.map(str));
const feeds=["BTC","ETH","XLM","USDC","PYUSD"];
const r=await sim("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3","read_price_data",[vecStr(feeds)]);
const now=Math.floor(Date.now()/1000);
console.log("now",now,new Date(now*1000).toISOString());
feeds.forEach((f,i)=>{const d=r[i];console.log(f,"price",d.price.toString(),"write_age_s",now-Number(d.write_timestamp)/1000,"pkg_age_s",now-Number(d.package_timestamp)/1000);});
const asset=s=>StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"),StellarSdk.xdr.ScVal.scvSymbol(s)]);
for(const f of ["USDC","XLM","BTC"]){const d=await sim("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63","lastprice",[asset(f)]);console.log("reflector",f,d.price.toString(),"age_s",now-Number(d.timestamp));}
console.log("reflector resolution",await sim("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63","resolution",[]));
