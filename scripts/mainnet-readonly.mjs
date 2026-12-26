// Read-only Stellar mainnet proof, no spend: simulate (never sign, never
// submit) Reflector mainnet SEP-40 lastprice reads for BTC and USDC via a
// free public mainnet RPC. The source account is only a sequence-number
// placeholder for the simulation envelope; nothing is authorized.
// Scrub itself is NOT deployed on mainnet. This proves the same oracle
// interface the quorum reads on testnet answers live on mainnet, and that
// the peg/valuation inputs exist there. Mainnet deployment would need a
// funded account (real XLM), an independent audit first, and the maintainers' decision.
// Reflector mainnet external CEX/DEX oracle, per Stellar developer docs
// oracle providers page: CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN
import * as StellarSdk from "@stellar/stellar-sdk";

const RPCS = [
  process.env.SCRUB_MAINNET_RPC_URL,
  "https://mainnet.sorobanrpc.com",
  "https://soroban-rpc.mainnet.stellar.gateway.fm",
].filter(Boolean);
const REFLECTOR_MAINNET = "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN";
// Circle USDC issuer account: exists on mainnet, used only so the
// simulation envelope carries a real sequence number. Never signed.
const PLACEHOLDER_SOURCE = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const PASSPHRASE = "Public Global Stellar Network ; September 2015";

async function readAsset(server, account, symbol) {
  const contract = new StellarSdk.Contract(REFLECTOR_MAINNET);
  const asset = StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"),
    StellarSdk.xdr.ScVal.scvSymbol(symbol),
  ]);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call("lastprice", asset))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const value = StellarSdk.scValToNative(sim.result.retval);
  if (!value) throw new Error(`no ${symbol} price returned`);
  return value; // { price: bigint (14 decimals), timestamp: bigint }
}

let lastError;
for (const rpc of RPCS) {
  try {
    const server = new StellarSdk.rpc.Server(rpc);
    const health = await server.getHealth();
    const account = await server.getAccount(PLACEHOLDER_SOURCE);
    const out = { rpc, latestLedger: health.latestLedger, reflector: REFLECTOR_MAINNET };
    for (const symbol of ["BTC", "USDC"]) {
      const { price, timestamp } = await readAsset(server, account, symbol);
      out[symbol] = {
        price14dec: price.toString(),
        priceUsd: (Number(price) / 1e14).toFixed(symbol === "USDC" ? 5 : 2),
        timestamp: Number(timestamp),
        ageSecs: Math.floor(Date.now() / 1000) - Number(timestamp),
      };
    }
    console.log(JSON.stringify(out, null, 2));
    console.log(
      "RESULT: mainnet Reflector reads live via simulation only. Nothing signed, nothing submitted, no XLM spent. Scrub is not deployed on mainnet."
    );
    process.exit(0);
  } catch (e) {
    lastError = e;
    console.error(`rpc ${rpc} failed: ${String(e.message || e).slice(0, 200)}`);
  }
}
console.error("RESULT: NETWORK UNREACHABLE for mainnet read-only check:", lastError?.message);
process.exit(2);
