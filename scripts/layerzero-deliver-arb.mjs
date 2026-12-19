// LayerZero delivery proof: Stellar testnet (40600) -> Arbitrum Sepolia
// (40231), where a default receive library for 40600 exists (Base Sepolia
// has none). Deploys ScrubLayerZeroReceiver on Arbitrum Sepolia, sets
// peers and explicit Stellar send config, sends the route message, and
// polls the receiver until lzReceive lands.
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ethers } from "ethers";
import {
  ROOT, getDeployer, invoke, simulate,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scVec, scStruct,
} from "./lib.mjs";
import { compileAll } from "../evm/scripts/compile.mjs";

const ENDPOINT = "CALTBA5S6GRJEHAXFP45LGGLKWWAF7HTZCPNUBUJF2HWWRRLQNV35AIV";
const ULN302 = "CCMLPCAWCPIIMXOHJJKU3NZLOFTT2O6QTB2UUFPN6SEHLK35QRHVKKMB";
const EXECUTOR = "CCAVZ7ESAV3PDJ6PISRCXVZCXFFH4NGI7K7MVMZZDR33LC5AD3UPZATT";
const STELLAR_DVN = "CB7EWGPRGD3R3CD2DIYIVXMOEFDINVBGBFFQLFMEMXFWJFJIMHA7ZLSA";
const SRC_EID = 40600;
const DST_EID = 40231; // Arbitrum Sepolia
const EVM_ENDPOINT = "0x6edce65403992e310a62460808c4b910d972f10f";
const CONFIRMATIONS = 1;

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const lz = deployments.layerzero;
const arb = (deployments.layerzero.arbSepolia ??= {});
function save() {
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
}
function lzReceiveOptions(gas) {
  const g = Buffer.alloc(16);
  g.writeBigUInt64BE(BigInt(gas), 8);
  return Buffer.concat([Buffer.from([0x00, 0x03, 0x01, 0x00, 0x11, 0x01]), g]);
}
const options = lzReceiveOptions(200_000);
const message = Buffer.from(`SCRUB:LAYERZERO:ROUTE:${deployments.routeId}`);

const deployer = await getDeployer();
const deployerAddr = deployer.publicKey();
const evmKey = process.env.DEPLOYER_PRIVATE_KEY
  ?? JSON.parse(fs.readFileSync(path.join(ROOT, ".keys/evm.json"), "utf8")).privateKey;
const provider = new ethers.JsonRpcProvider(
  process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc",
);
if ((await provider.getNetwork()).chainId !== 421614n) throw new Error("RPC is not Arbitrum Sepolia");
const wallet = new ethers.Wallet(evmKey, provider);
console.log("arb deployer", wallet.address, ethers.formatEther(await provider.getBalance(wallet.address)), "ETH");

const artifact = compileAll().ScrubLayerZeroReceiver;
if (!arb.receiver) {
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const r = await factory.deploy(EVM_ENDPOINT);
  const receipt = await r.waitForDeployment().then(() => r.deploymentTransaction().wait());
  arb.receiver = await r.getAddress();
  arb.receiverDeployTx = receipt.hash;
  save();
  console.log("receiver deployed", arb.receiver, receipt.hash);
}
const receiver = new ethers.Contract(arb.receiver, artifact.abi, wallet);
const endpoint = new ethers.Contract(EVM_ENDPOINT, [
  "function eid() view returns (uint32)",
  "function defaultReceiveLibrary(uint32) view returns (address)",
  "function getReceiveLibrary(address,uint32) view returns (address,bool)",
  "function getConfig(address,address,uint32,uint32) view returns (bytes)",
  "function setConfig(address,address,tuple(uint32 eid,uint32 configType,bytes config)[])",
], wallet);
console.log("endpoint eid", await endpoint.eid());
const defaultLib = await endpoint.defaultReceiveLibrary(SRC_EID);
console.log("default receive library for 40600", defaultLib);
arb.defaultReceiveLibrary = defaultLib;
const [recvLib, isDefault] = await endpoint.getReceiveLibrary(arb.receiver, SRC_EID);
console.log("receiver receive library", recvLib, "isDefault", isDefault);
arb.receiveLibrary = recvLib;

// Peers both ways
const receiverPeer = Buffer.concat([Buffer.alloc(12), Buffer.from(arb.receiver.slice(2), "hex")]);
const currentPeer = await simulate(lz.adapter, "peer", [scU32(DST_EID)], deployerAddr);
if (!currentPeer.value || !Buffer.from(currentPeer.value).equals(receiverPeer)) {
  const { hash } = await invoke(deployer, lz.adapter, "set_peer",
    [scU32(DST_EID), scBytes(receiverPeer)], "adapter set_peer 40231");
  arb.setPeerTx = hash; save();
  console.log("adapter set_peer tx", hash);
}
const adapterPayload = "0x" + Buffer.from(StellarSdk.StrKey.decodeContract(lz.adapter)).toString("hex");
if ((await receiver.peers(SRC_EID)).toLowerCase() !== adapterPayload.toLowerCase()) {
  const receipt = await (await receiver.setPeer(SRC_EID, adapterPayload)).wait();
  arb.evmSetPeerTx = receipt.hash; save();
  console.log("receiver setPeer tx", receipt.hash);
}

// Stellar explicit send config for 40231
const oappUln = await simulate(ULN302, "oapp_send_uln_config", [scAddress(lz.adapter), scU32(DST_EID)], deployerAddr);
const oappExec = await simulate(ULN302, "oapp_executor_config", [scAddress(lz.adapter), scU32(DST_EID)], deployerAddr);
if (!oappUln.value || !oappExec.value) {
  const ulnConfigXdr = scStruct({
    uln_config: scStruct({
      confirmations: scU64(CONFIRMATIONS),
      optional_dvn_threshold: scU32(0),
      optional_dvns: scVec([]),
      required_dvns: scVec([scAddress(STELLAR_DVN)]),
    }),
    use_default_confirmations: scBool(false),
    use_default_optional_dvns: scBool(false),
    use_default_required_dvns: scBool(false),
  }).toXDR();
  const execConfigXdr = scStruct({ executor: scAddress(EXECUTOR), max_message_size: scU32(10000) }).toXDR();
  const params = scVec([
    scStruct({ config: scBytes(execConfigXdr), config_type: scU32(1), eid: scU32(DST_EID) }),
    scStruct({ config: scBytes(ulnConfigXdr), config_type: scU32(2), eid: scU32(DST_EID) }),
  ]);
  const { hash } = await invoke(deployer, ENDPOINT, "set_config",
    [scAddress(deployerAddr), scAddress(lz.adapter), scAddress(ULN302), params],
    "endpoint set_config 40231");
  arb.setConfigTx = hash; save();
  console.log("stellar set_config tx", hash);
}

// EVM receive ULN config: inspect default; pin explicit if empty
const ulnType = "tuple(uint64 confirmations,uint8 requiredDVNCount,uint8 optionalDVNCount,uint8 optionalDVNThreshold,address[] requiredDVNs,address[] optionalDVNs)";
try {
  const raw = await endpoint.getConfig(arb.receiver, recvLib, SRC_EID, 2);
  const [cfg] = ethers.AbiCoder.defaultAbiCoder().decode([ulnType], raw);
  console.log("receive ULN config", JSON.stringify(cfg, (k, v) => typeof v === "bigint" ? v.toString() : v));
  arb.receiveUlnConfig = {
    confirmations: Number(cfg.confirmations),
    requiredDVNs: [...cfg.requiredDVNs],
  };
  save();
} catch (e) {
  console.log("getConfig receive ULN failed:", e.shortMessage ?? e.message);
}

const baselineCount = await receiver.receivedCount();
console.log(`receiver receivedCount baseline=${baselineCount}, dispatching routeId=${deployments.routeId}`);
if (arb.sendTx && !process.argv.includes("--force-send")) {
  console.log("send already recorded", arb.sendTx);
} else {
  const quote = await simulate(lz.adapter, "quote_message",
    [scU32(DST_EID), scBytes(message), scBytes(options)], deployerAddr);
  if (quote.error) throw new Error("quote failed: " + quote.error);
  const nativeFee = BigInt(quote.value.native_fee);
  console.log("quote native_fee stroops", nativeFee.toString());
  const { hash, value } = await invoke(deployer, lz.adapter, "send_message",
    [scAddress(deployerAddr), scU32(DST_EID), scBytes(message), scBytes(options), scI128(nativeFee * 2n)],
    "adapter send_message -> Arbitrum Sepolia");
  if (arb.sendTx) {
    arb.previousDispatches = [...(arb.previousDispatches ?? []),
      { sendTx: arb.sendTx, guid: arb.guid ?? null, nonce: arb.nonce ?? null, deliveryTx: arb.deliveryTx ?? null, receivedCount: arb.receivedCount ?? null }];
  }
  Object.assign(arb, {
    dstEid: DST_EID, sendTx: hash, routeId: deployments.routeId,
    guid: "0x" + Buffer.from(value.guid).toString("hex"),
    nonce: Number(value.nonce),
    nativeFeeStroops: Number(value.fee.native_fee),
  });
  save();
  console.log("send tx", hash, "guid", arb.guid, "nonce", arb.nonce);
}

// Poll delivery
const waitSeconds = Number(process.env.LZ_WAIT_SECS || 900);
for (let waited = 0; waited <= waitSeconds; waited += 20) {
  const count = await receiver.receivedCount();
  console.log(`+${waited}s receivedCount=${count}`);
  if (count > baselineCount) {
    const guid = await receiver.lastGuid();
    const msgHash = await receiver.lastMessageHash();
    console.log("DELIVERED guid", guid, "messageHash", msgHash);
    // Find delivery tx from MessageReceived logs
    const latest = await provider.getBlockNumber();
    const logs = await receiver.queryFilter(receiver.filters.MessageReceived(), Math.max(0, latest - 100000), "latest");
    const deliveryTx = logs.at(-1)?.transactionHash ?? null;
    console.log("delivery tx", deliveryTx);
    Object.assign(arb, { delivered: true, deliveryTx, deliveredGuid: guid, receivedCount: Number(count) });
    deployments.gates.layerzeroRail =
      "real message sent from Stellar testnet via EndpointV2 and delivered to Arbitrum Sepolia receiver (Base Sepolia has no receive library for EID 40600)";
    save();
    process.exit(0);
  }
  if (waited < waitSeconds) await new Promise((r) => setTimeout(r, 20_000));
}
console.log("not delivered within wait window");
process.exit(2);
