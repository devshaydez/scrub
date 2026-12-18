import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "fs";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
for (const [name,id] of Object.entries({redstone:"CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",dia:"CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4",cctp:"CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP"})) {
  try {
    const wasm = await server.getContractWasmByContractId(id);
    fs.writeFileSync(`/tmp/${name}.wasm`, wasm);
    console.log(name, wasm.length);
  } catch(e){ console.log(name,"ERR",e.message); }
}
