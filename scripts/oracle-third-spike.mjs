import * as StellarSdk from "@stellar/stellar-sdk";
import { simulate, getDeployer } from "./lib.mjs";
const deployer = await getDeployer();
const src = deployer.publicKey();
const scStr = (s) => StellarSdk.xdr.ScVal.scvString(s);
const BAND = "CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF";
for (const [fn,args] of [["get_reference_data",[scStr("USDC"),scStr("USD")]],["get_ref_data",[scStr("USDC")]]]) {
  console.log("band", fn, JSON.stringify(await simulate(BAND, fn, args, src), (_,v)=>typeof v==="bigint"?v.toString():v));
}
const DIA = "CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4";
console.log("dia read_oracle_value", JSON.stringify(await simulate(DIA,"read_oracle_value",[scStr("USDC/USD")],src),(_,v)=>typeof v==="bigint"?v.toString():v));
import { scBytes, scU32 } from "./lib.mjs";
const CL = "CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4";
const btc = Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000","hex");
console.log("chainlink description BTC", JSON.stringify(await simulate(CL,"description",[scBytes(btc)],src),(_,v)=>typeof v==="bigint"?v.toString():v));
console.log("chainlink latest_round BTC 18", JSON.stringify(await simulate(CL,"latest_round",[scBytes(btc),scU32(18)],src),(_,v)=>typeof v==="bigint"?v.toString():v));
console.log("now", Math.floor(Date.now()/1000));
