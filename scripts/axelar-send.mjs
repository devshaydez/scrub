// Deploy the Scrub Axelar adapter to Stellar testnet and send one real
// Axelar GMP message carrying the Scrub route id as payload.
//
// Real rail, free testnet only. This is NOT the mock in
// contracts/mock-rails: it pays gas to the live Axelar gas service and
// calls the live Axelar gateway in one transaction, per
// https://docs.axelar.dev/gmp/integrations/stellar/gmp-messages
//
//   source chain      stellar-2026-q1-2 (Stellar testnet, Amplifier)
//   gateway           CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3
//   gas service       CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV
//   XLM SAC           CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
//   destination chain base-sepolia (Axelar testnet registry name)
//   destination       ScrubVault on Base Sepolia (deployments.evmVault)
//   payload           32-byte Scrub route id (deployments.routeId)
//
// Honest scope: a real GMP message is sent and gas-paid. No tokens move
// over Axelar, and ScrubVault does not implement Axelar's executable
// interface, so destination execution is expected to fail/be skipped;
// approval on the destination gateway is the cross-chain proof.
//
// Usage:
//   stellar contract build --package scrub-axelar-adapter
//   node scripts/axelar-send.mjs            # deploy if needed, send once
//   node scripts/axelar-send.mjs --status   # only re-check Axelarscan
//   node scripts/axelar-send.mjs --force    # send another message
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  ROOT, server, getDeployer, uploadWasm, createContract, invoke,
  scAddress, scBytes, scI128,
} from "./lib.mjs";

const SOURCE_CHAIN = "stellar-2026-q1-2";
const GATEWAY = "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3";
const GAS_SERVICE = "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const DESTINATION_CHAIN = "base-sepolia";
const AXELARSCAN_API = "https://testnet.api.axelarscan.io";
const WASM = path.join(ROOT, "target/wasm32v1-none/release/scrub_axelar_adapter.wasm");
const deploymentsPath = path.join(ROOT, "deployments.json");

const scString = (s) => StellarSdk.nativeToScVal(s, { type: "string" });

function readDeployments() {
  return JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
}
// Re-read before every write and merge only our fields, so parallel work
// on deployments.json is not clobbered.
function writeDeployments(mutate) {
  const deployments = readDeployments();
  mutate(deployments);
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
  return deployments;
}

async function estimateGasStroops() {
  const res = await fetch(`${AXELARSCAN_API}/gmp/estimateGasFee`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sourceChain: SOURCE_CHAIN,
      destinationChain: DESTINATION_CHAIN,
      gasLimit: "200000",
      gasMultiplier: "auto",
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`estimateGasFee ${res.status}: ${text.slice(0, 200)}`);
  const estimate = BigInt(JSON.parse(text));
  if (estimate <= 0n) throw new Error(`estimateGasFee returned ${text}`);
  return estimate;
}

async function axelarscanStatus(txHash) {
  for (const hash of [txHash, `0x${txHash}`]) {
    try {
      const res = await fetch(`${AXELARSCAN_API}/gmp/searchGMP`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ txHash: hash }),
      });
      const body = await res.json().catch(() => null);
      const row = body?.data?.[0];
      if (row) {
        return {
          status: row.status ?? null,
          simplifiedStatus: row.simplified_status ?? null,
          messageId: row.message_id ?? row.id ?? null,
          sourceChain: row.call?.chain ?? row.source_chain ?? null,
          destinationChain:
            row.approved?.chain ?? row.call?.returnValues?.destinationChain ?? null,
          destinationAddress:
            row.call?.returnValues?.destinationContractAddress ?? null,
          gasPaid: Boolean(row.gas_paid),
          insufficientFee: Boolean(row.is_insufficient_fee),
          approvedChain: row.approved?.chain ?? null,
        };
      }
    } catch (e) {
      console.log("axelarscan query error:", e.message);
    }
  }
  return null;
}

const deployments0 = readDeployments();
const destinationAddress = deployments0.evmVault;
const routeId = deployments0.routeId;
if (!destinationAddress || !routeId) {
  throw new Error("deployments.json needs evmVault and routeId");
}

if (process.argv.includes("--status")) {
  const tx = deployments0.axelar?.tx || deployments0.txs?.axelarSend;
  if (!tx) throw new Error("no axelar tx in deployments.json yet");
  const rpcTx = await server.getTransaction(tx);
  console.log("stellar RPC tx", tx, "status", rpcTx.status, "ledger", rpcTx.ledger);
  console.log("axelarscan:", JSON.stringify(await axelarscanStatus(tx)));
  process.exit(0);
}

const deployer = await getDeployer();
console.log("deployer", deployer.publicKey());

// Friendbot top-up if the deployer is nearly empty (free testnet XLM).
try {
  const res = await fetch(`https://horizon-testnet.stellar.org/accounts/${deployer.publicKey()}`);
  const acct = await res.json();
  const native = acct.balances?.find((b) => b.asset_type === "native");
  console.log("deployer XLM balance", native?.balance);
  if (!native || Number(native.balance) < 100) {
    const fb = await fetch(`https://friendbot.stellar.org/?addr=${deployer.publicKey()}`);
    console.log("friendbot top-up status", fb.status);
  }
} catch (e) {
  console.log("balance check skipped:", e.message);
}

let adapterId = readDeployments().contracts?.axelarAdapter;
if (!adapterId) {
  if (!fs.existsSync(WASM)) {
    throw new Error(`missing ${WASM} - run: stellar contract build --package scrub-axelar-adapter`);
  }
  const { wasmHash } = await uploadWasm(deployer, WASM, "axelar-adapter");
  const created = await createContract(deployer, wasmHash, [
    scAddress(deployer.publicKey()),
    scAddress(GATEWAY),
    scAddress(GAS_SERVICE),
    scAddress(XLM_SAC),
  ], "axelar-adapter");
  adapterId = created.contractId;
  writeDeployments((d) => {
    d.contracts = { ...d.contracts, axelarAdapter: adapterId };
    d.txs = { ...d.txs, deploy_axelarAdapter: created.txHash };
  });
}
console.log("axelar adapter", adapterId);

const existingTx = readDeployments().axelar?.tx;
if (existingTx && !process.argv.includes("--force")) {
  console.log("axelar message already sent, tx", existingTx, "(use --force to send another)");
  console.log("axelarscan:", JSON.stringify(await axelarscanStatus(existingTx)));
  process.exit(0);
}

// Estimate right before sending; pay 3x as buffer (unused gas is refunded
// to the spender by the gas service). Testnet XLM is free.
const estimate = await estimateGasStroops();
const gasPaid = estimate * 3n;
console.log(`gas estimate ${estimate} stroops, paying ${gasPaid} stroops (${Number(gasPaid) / 1e7} XLM)`);

const payload = Buffer.from(routeId.replace(/^0x/, ""), "hex");
const sent = await invoke(deployer, adapterId, "send_route_message", [
  scAddress(deployer.publicKey()),
  scString(DESTINATION_CHAIN),
  scString(destinationAddress),
  scBytes(payload),
  scI128(gasPaid),
], "axelar send_route_message");
console.log("axelar send tx", sent.hash, "cpuInsns", sent.cpu);

// Verify on Stellar RPC.
const rpcTx = await server.getTransaction(sent.hash);
console.log("RPC verify: status", rpcTx.status, "ledger", rpcTx.ledger);
if (rpcTx.status !== "SUCCESS") throw new Error(`tx not SUCCESS: ${rpcTx.status}`);

// Poll Axelarscan briefly; confirmation/approval can take longer than this.
let scan = null;
const pollSecs = Number(process.env.AXELAR_POLL_SECS || 60);
for (let waited = 0; waited <= pollSecs; waited += 10) {
  scan = await axelarscanStatus(sent.hash);
  console.log("axelarscan:", JSON.stringify(scan));
  if (scan?.status) break;
  if (waited < pollSecs) await new Promise((r) => setTimeout(r, 10_000));
}

writeDeployments((d) => {
  d.contracts = { ...d.contracts, axelarAdapter: adapterId };
  d.txs = { ...d.txs, axelarSend: sent.hash };
  d.axelar = {
    rail: "real Axelar GMP message (testnet), no tokens moved",
    sourceChain: SOURCE_CHAIN,
    gateway: GATEWAY,
    gasService: GAS_SERVICE,
    xlmToken: XLM_SAC,
    adapter: adapterId,
    destinationChain: DESTINATION_CHAIN,
    destinationAddress,
    payloadRouteId: routeId,
    gasEstimateStroops: estimate.toString(),
    gasPaidStroops: gasPaid.toString(),
    tx: sent.hash,
    messageId: scan?.messageId ?? null,
    axelarscanStatus: scan?.status ?? "not indexed yet at send time",
    axelarscanUrl: `https://testnet.axelarscan.io/gmp/${sent.hash}`,
    note: "Destination is ScrubVault on Base Sepolia, which does not implement Axelar executable; approval is the proof, execution there is not expected.",
  };
});
console.log("deployments.json updated with axelar adapter + tx");
