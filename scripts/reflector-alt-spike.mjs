import * as StellarSdk from "@stellar/stellar-sdk";
import { simulate, getDeployer, scAddress } from "./lib.mjs";
const src = (await getDeployer()).publicKey();
const other = (s) => StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol(s)]);
const stellar = (a) => StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Stellar"), scAddress(a)]);
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const feeds = {
  reflector_testnet_dex: "CA2NWEPNC6BD5KELGJDVWWTXUE7ASDKTNQNL6DN3TGBVWFEWSVVGMUAF",
  reflector_pubnet_dex_on_testnet: "CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP",
  reflector_fiat: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
};
for (const [name, id] of Object.entries(feeds)) {
  console.log("\n==", name, id);
  for (const [fn, args] of [["decimals",[]],["base",[]],["assets",[]],
    ["lastprice",[other("USDC")]],["lastprice",[stellar(USDC_SAC)]],["lastprice",[other("USD")]]]) {
    const r = await simulate(id, fn, args, src);
    console.log(fn, JSON.stringify(r, (_,v)=>typeof v==="bigint"?v.toString():v).slice(0,600));
  }
}
console.log("now", Math.floor(Date.now()/1000));
