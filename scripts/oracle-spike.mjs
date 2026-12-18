// Oracle spike: simulate SEP-40 reads against real Stellar testnet oracles.
// No transaction is submitted; simulation only.
import * as StellarSdk from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const SOURCE = "GBTMBBB2IGWTW6MMHTXVNJPUA7LAFHWAM7HM5BNKLU4JULUSRR6YL5EO"; // friendbot funded test account

const ORACLES = {
  Reflector: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  RedStone: "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",
  DIA: "CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4",
};

const server = new StellarSdk.rpc.Server(RPC);

function assetOther(symbol) {
  return StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"),
    StellarSdk.xdr.ScVal.scvSymbol(symbol),
  ]);
}

async function simulate(contractId, fn, args) {
  const account = await server.getAccount(SOURCE);
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    return { error: sim.error };
  }
  const retval = sim.result?.retval;
  return {
    value: retval ? StellarSdk.scValToNative(retval) : null,
    cpu: sim.cost?.cpuInsns,
    mem: sim.cost?.memBytes,
  };
}

for (const [name, id] of Object.entries(ORACLES)) {
  console.log(`\n== ${name} ${id}`);
  for (const [fn, args] of [
    ["decimals", []],
    ["base", []],
    ["assets", []],
    ["lastprice", [assetOther("XLM")]],
    ["lastprice", [assetOther("USDC")]],
    ["lastprice", [assetOther("BTC")]],
  ]) {
    try {
      const r = await simulate(id, fn, args);
      const label = fn;
      console.log(label, JSON.stringify(r, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
    } catch (e) {
      console.log(fn, "THREW", e.message);
    }
  }
}
