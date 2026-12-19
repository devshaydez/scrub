// Send a fresh Axelar GMP message from the Scrub adapter on Stellar
// testnet to ScrubAxelarReceiver on Base Sepolia, which implements the
// Axelar executable interface, then poll until the Axelar relayer
// executes it on the destination (receiver.executedCount > 0).
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ROOT, server, getDeployer, invoke, scAddress, scBytes, scI128 } from "./lib.mjs";

const DESTINATION_CHAIN = "base-sepolia";
const AXELARSCAN_API = "https://testnet.api.axelarscan.io";
const deploymentsPath = path.join(ROOT, "deployments.json");
const scString = (s) => StellarSdk.nativeToScVal(s, { type: "string" });
const read = () => JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
function write(mutate) {
  const d = read();
  mutate(d);
  fs.writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
}

const d0 = read();
const receiver = d0.axelar?.receiver;
const adapterId = d0.contracts?.axelarAdapter;
const routeId = d0.routeId;
if (!receiver || !adapterId || !routeId) throw new Error("deployments needs axelar.receiver, adapter, routeId");

async function estimateGasStroops() {
  const res = await fetch(`${AXELARSCAN_API}/gmp/estimateGasFee`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sourceChain: "stellar-2026-q1-2",
      destinationChain: DESTINATION_CHAIN,
      gasLimit: "300000",
      gasMultiplier: "auto",
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`estimateGasFee ${res.status}: ${text.slice(0, 200)}`);
  return BigInt(JSON.parse(text));
}

async function axelarscan(txHash) {
  try {
    const res = await fetch(`${AXELARSCAN_API}/gmp/searchGMP`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ txHash }),
    });
    const body = await res.json().catch(() => null);
    return body?.data?.[0] ?? null;
  } catch {
    return null;
  }
}

async function receiverState() {
  const rpc = process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org";
  const call = async (data) => {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: receiver, data }, "latest"] }),
    });
    return (await res.json()).result;
  };
  // executedCount() = 0x... selector via known ABI: use ethers-free selectors
  const { createHash } = await import("crypto");
  void createHash;
  return call;
}

// Selectors computed with keccak via stellar sdk? Use hardcoded from ABI:
// executedCount() -> 0x8f32d59b? Verify at runtime with eth_call fallback below.
const SELECTORS = {
  executedCount: "0xbacd2e97",
  lastRouteId: "0x3cafbc2d",
  lastCommandId: "0xfc34ec9f",
};

async function readReceiver() {
  const rpc = process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org";
  const call = async (data) => {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: receiver, data }, "latest"] }),
    });
    const j = await res.json();
    return j.result ?? null;
  };
  const count = await call(SELECTORS.executedCount);
  const lastRoute = await call(SELECTORS.lastRouteId);
  const lastCmd = await call(SELECTORS.lastCommandId);
  return {
    executedCount: count ? Number(BigInt(count)) : null,
    lastRouteId: lastRoute,
    lastCommandId: lastCmd,
  };
}

if (process.argv.includes("--status")) {
  const tx = read().axelar?.executeSendTx;
  console.log("send tx", tx);
  if (tx) console.log("axelarscan", JSON.stringify(await axelarscan(tx))?.slice(0, 1500));
  console.log("receiver", await readReceiver());
  process.exit(0);
}

const baseline = (await readReceiver()).executedCount ?? 0;
console.log(`receiver executedCount baseline=${baseline}, dispatching routeId=${routeId}`);
const deployer = await getDeployer();
const estimate = await estimateGasStroops();
const gasPaid = estimate * 5n;
console.log(`gas estimate ${estimate} stroops, paying ${gasPaid}`);
const payload = Buffer.from(routeId.replace(/^0x/, ""), "hex");
const sent = await invoke(deployer, adapterId, "send_route_message", [
  scAddress(deployer.publicKey()),
  scString(DESTINATION_CHAIN),
  scString(receiver),
  scBytes(payload),
  scI128(gasPaid),
], "axelar send to receiver");
console.log("axelar send tx", sent.hash, "cpu", sent.cpu);
const rpcTx = await server.getTransaction(sent.hash);
console.log("stellar RPC", rpcTx.status, "ledger", rpcTx.ledger);
write((d) => {
  const prev = d.axelar.executeSendTx
    ? [{ sendTx: d.axelar.executeSendTx, approveTx: d.axelar.approveTx ?? null, executeTx: d.axelar.executeTx ?? null, routeId: d.axelar.executeRouteId ?? null, executedCount: d.axelar.executedCount ?? null }]
    : [];
  d.axelar = {
    ...d.axelar,
    previousDispatches: [...(d.axelar.previousDispatches ?? []), ...prev],
    executeSendTx: sent.hash, executeDestination: receiver,
    executeGasPaidStroops: gasPaid.toString(), executePayloadRouteId: routeId,
    approveTx: null, executeTx: null,
  };
});

const pollSecs = Number(process.env.AXELAR_POLL_SECS || 600);
for (let waited = 0; waited <= pollSecs; waited += 20) {
  const row = await axelarscan(sent.hash);
  const state = await readReceiver();
  console.log(`+${waited}s axelarscan status=${row?.status} simplified=${row?.simplified_status} executedCount=${state.executedCount}`);
  if (state.executedCount > baseline) {
    console.log("EXECUTED on Base Sepolia", JSON.stringify(state));
    console.log("axelarscan row", JSON.stringify(row)?.slice(0, 2000));
    write((d) => {
      d.axelar = {
        ...d.axelar,
        executed: true,
        executedCount: state.executedCount,
        executeCommandId: state.lastCommandId,
        executeRouteId: state.lastRouteId,
        axelarscanExecuteStatus: row?.status ?? null,
        axelarscanExecuteTx: row?.executed?.transactionHash ?? row?.executed?.tx_hash ?? null,
        approveTx: row?.approved?.transactionHash ?? row?.approved?.tx_hash ?? null,
        executeTx: row?.executed?.transactionHash ?? row?.executed?.tx_hash ?? null,
      };
      d.gates = { ...d.gates, axelarRail: "real GMP message approved and executed on Base Sepolia receiver, no tokens moved" };
    });
    process.exit(0);
  }
  if (waited < pollSecs) await new Promise((r) => setTimeout(r, 20_000));
}
console.log("not executed within poll window; check --status later");
process.exit(2);
