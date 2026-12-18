import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "fs";
const server = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const BAND = "CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF";
try {
  const wasm = await server.getContractWasmByContractId(BAND);
  fs.writeFileSync("/tmp/band.wasm", wasm);
  console.log("band wasm bytes", wasm.length);
} catch (e) { console.log("band wasm ERR", e.message); }
