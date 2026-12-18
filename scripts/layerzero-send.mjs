// Real LayerZero V2 send proof for Scrub: Stellar testnet -> Base Sepolia.
//
// Unlike the MOCKED LayerZero rail in contracts/mock-rails, this wires the
// live LayerZero deployment end to end and sends one real message, paid in
// testnet XLM:
//   1. deploy contracts/layerzero-adapter (minimal Soroban OApp) if needed
//      (the endpoint rejects G-address senders, ULN302 error #17, so the
//      adapter contract is the OApp sender);
//   2. deploy evm/contracts/ScrubLayerZeroReceiver.sol on Base Sepolia if
//      needed (a real lzReceive target, so delivery can land);
//   3. set peers both ways (adapter <-> receiver);
//   4. configure the security stack explicitly: on Stellar via
//      endpoint.set_config (executor + send ULN: LayerZero Labs DVN,
//      1 confirmation, mirroring the pathway default). On Base Sepolia
//      pinning ReceiveUln302 + receive ULN config is attempted but the
//      endpoint currently reverts LZ_UnsupportedEid for EID 40600 (no
//      default send/receive library for Stellar testnet there, verified
//      on-chain 2026-12-18; Ethereum/Arbitrum Sepolia and BSC testnet do
//      have defaults, but the deployer holds no gas on those chains and
//      their faucets gate on mainnet balance / captcha). The send itself
//      is real and paid; delivery on Base Sepolia is blocked by that
//      missing pathway config until LayerZero enables it;
//   5. quote, then adapter.send_message(...) carrying the Scrub route id;
//   6. verify the Stellar tx on RPC and poll the receiver + LayerZero
//      testnet scan API for delivery.
//
// Addresses (LayerZero metadata registry,
// https://metadata.layerzero-api.com/v1/metadata/deployments):
//   Stellar testnet EID 40600, endpoint CALT...35AIV, ULN302 CCML...KKMB,
//   executor CCAV...TATT, LayerZero Labs DVN CB7E...ZLSA
//   Base Sepolia EID 40245, endpoint 0x6edc...f10f,
//   ReceiveUln302 0x1252...12c8d, LayerZero Labs DVN 0xe1a1...bb2d6
//
// Keys: .keys/deployer.json + .keys/evm.json (gitignored, testnet only),
// or STELLAR_SECRET / DEPLOYER_PRIVATE_KEY env. Never commit a key.
// Idempotent: existing deployments/config in deployments.json are reused;
// an existing send is not repeated unless --force-send is passed.
// Usage: node scripts/layerzero-send.mjs [--force-send] [--wait-seconds N]
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ethers } from "ethers";
import {
  ROOT, getDeployer, uploadWasm, createContract, invoke, simulate,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scVec, scStruct,
} from "./lib.mjs";
import { compileAll } from "../evm/scripts/compile.mjs";

const ENDPOINT = "CALTBA5S6GRJEHAXFP45LGGLKWWAF7HTZCPNUBUJF2HWWRRLQNV35AIV";
const ULN302 = "CCMLPCAWCPIIMXOHJJKU3NZLOFTT2O6QTB2UUFPN6SEHLK35QRHVKKMB";
const EXECUTOR = "CCAVZ7ESAV3PDJ6PISRCXVZCXFFH4NGI7K7MVMZZDR33LC5AD3UPZATT";
const STELLAR_DVN = "CB7EWGPRGD3R3CD2DIYIVXMOEFDINVBGBFFQLFMEMXFWJFJIMHA7ZLSA"; // LayerZero Labs
const NATIVE_XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const SRC_EID = 40600; // Stellar testnet
const DST_EID = 40245; // Base Sepolia
const EVM_ENDPOINT = "0x6edce65403992e310a62460808c4b910d972f10f";
const EVM_RECEIVE_ULN = "0x12523de19dc41c91f7d2093e0cfbb76b17012c8d";
const EVM_DVN = "0xe1a12515f9ab2764b887bf60b923ca494ebbb2d6"; // LayerZero Labs
const CONFIRMATIONS = 1;

const args = process.argv.slice(2);
const forceSend = args.includes("--force-send");
const waitSeconds = Number(args[args.indexOf("--wait-seconds") + 1]) || 600;

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
deployments.layerzero ??= {};
const lz = deployments.layerzero;
function save() {
  fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
}

// Type-3 options: executor lzReceive with 200k destination gas.
// 0x0003 | worker 01 | len 0011 | type 01 | gas uint128
function lzReceiveOptions(gas) {
  const g = Buffer.alloc(16);
  g.writeBigUInt64BE(BigInt(gas), 8);
  return Buffer.concat([Buffer.from([0x00, 0x03, 0x01, 0x00, 0x11, 0x01]), g]);
}
const options = lzReceiveOptions(200_000);
const message = Buffer.from(`SCRUB:LAYERZERO:ROUTE:${deployments.routeId ?? "proof"}`);

const deployer = await getDeployer();
const deployerAddr = deployer.publicKey();
console.log("stellar deployer", deployerAddr);

// ---- 1. Soroban adapter ----
if (!lz.adapter) {
  const wasmPath = path.join(ROOT, "target/wasm32v1-none/release/scrub_layerzero_adapter.wasm");
  if (!fs.existsSync(wasmPath)) {
    throw new Error("adapter wasm missing; build: stellar contract build --package scrub-layerzero-adapter");
  }
  const { wasmHash, txHash: uploadTx } = await uploadWasm(deployer, wasmPath, "layerzero-adapter");
  const { contractId, txHash } = await createContract(
    deployer, wasmHash,
    [scAddress(deployerAddr), scAddress(ENDPOINT), scAddress(NATIVE_XLM)],
    "layerzero-adapter",
  );
  Object.assign(lz, { adapter: contractId, adapterWasmHash: wasmHash, adapterUploadTx: uploadTx, adapterDeployTx: txHash });
  save();
}
console.log("adapter", lz.adapter);

// ---- 2. EVM receiver ----
const evmKey = process.env.DEPLOYER_PRIVATE_KEY
  ?? JSON.parse(fs.readFileSync(path.join(ROOT, ".keys/evm.json"), "utf8")).privateKey;
const provider = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
if ((await provider.getNetwork()).chainId !== 84532n) throw new Error("RPC is not Base Sepolia");
const evmWallet = new ethers.Wallet(evmKey, provider);
console.log("evm deployer", evmWallet.address, ethers.formatEther(await provider.getBalance(evmWallet.address)), "ETH");

const receiverArtifact = compileAll().ScrubLayerZeroReceiver;
if (!lz.evmReceiver) {
  const factory = new ethers.ContractFactory(receiverArtifact.abi, receiverArtifact.bytecode, evmWallet);
  const receiver = await factory.deploy(EVM_ENDPOINT);
  const receipt = await receiver.waitForDeployment().then(() => receiver.deploymentTransaction().wait());
  lz.evmReceiver = await receiver.getAddress();
  lz.evmReceiverDeployTx = receipt.hash;
  save();
  console.log("receiver deployed", lz.evmReceiver, "tx", receipt.hash);
}
console.log("evm receiver", lz.evmReceiver);
const receiver = new ethers.Contract(lz.evmReceiver, receiverArtifact.abi, evmWallet);
const evmEndpoint = new ethers.Contract(EVM_ENDPOINT, [
  "function eid() view returns (uint32)",
  "function delegates(address) view returns (address)",
  "function getReceiveLibrary(address,uint32) view returns (address,bool)",
  "function setReceiveLibrary(address,uint32,address,uint256)",
  "function setConfig(address,address,tuple(uint32 eid,uint32 configType,bytes config)[])",
  "function getConfig(address,address,uint32,uint32) view returns (bytes)",
], evmWallet);

// ---- 3. Peers both ways ----
const receiverPeer = Buffer.concat([Buffer.alloc(12), Buffer.from(lz.evmReceiver.slice(2), "hex")]);
const currentPeer = await simulate(lz.adapter, "peer", [scU32(DST_EID)], deployerAddr);
if (!currentPeer.value || !Buffer.from(currentPeer.value).equals(receiverPeer)) {
  const { hash } = await invoke(deployer, lz.adapter, "set_peer",
    [scU32(DST_EID), scBytes(receiverPeer)], "adapter set_peer 40245");
  lz.setPeerTx = hash; save();
} else console.log("adapter peer already set");

const adapterPayload = "0x" + Buffer.from(StellarSdk.StrKey.decodeContract(lz.adapter)).toString("hex");
const currentEvmPeer = await receiver.peers(SRC_EID);
if (currentEvmPeer.toLowerCase() !== adapterPayload.toLowerCase()) {
  const tx = await receiver.setPeer(SRC_EID, adapterPayload);
  const receipt = await tx.wait();
  lz.evmSetPeerTx = receipt.hash; save();
  console.log("receiver setPeer tx", receipt.hash);
} else console.log("receiver peer already set");

// ---- 4a. Stellar explicit DVN/executor config (delegate = deployer) ----
const delegate = await simulate(ENDPOINT, "delegate", [scAddress(lz.adapter)], deployerAddr);
if (delegate.value !== deployerAddr) {
  const { hash } = await invoke(deployer, lz.adapter, "set_delegate",
    [scAddress(deployerAddr)], "adapter set_delegate");
  lz.setDelegateTx = hash; save();
} else console.log("endpoint delegate already deployer");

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
  const execConfigXdr = scStruct({
    executor: scAddress(EXECUTOR),
    max_message_size: scU32(10000),
  }).toXDR();
  const params = scVec([
    scStruct({ config: scBytes(execConfigXdr), config_type: scU32(1), eid: scU32(DST_EID) }),
    scStruct({ config: scBytes(ulnConfigXdr), config_type: scU32(2), eid: scU32(DST_EID) }),
  ]);
  const { hash } = await invoke(deployer, ENDPOINT, "set_config",
    [scAddress(deployerAddr), scAddress(lz.adapter), scAddress(ULN302), params],
    "endpoint set_config (executor + send ULN)");
  lz.setConfigTx = hash; save();
} else console.log("stellar OApp config already explicit");
const effUln = await simulate(ULN302, "effective_send_uln_config", [scAddress(lz.adapter), scU32(DST_EID)], deployerAddr);
const effExec = await simulate(ULN302, "effective_executor_config", [scAddress(lz.adapter), scU32(DST_EID)], deployerAddr);
console.log("effective send ULN", JSON.stringify(effUln.value, (k, v) => typeof v === "bigint" ? v.toString() : v));
console.log("effective executor", JSON.stringify(effExec.value));

// ---- 4b. Base Sepolia receive library + ULN config (no defaults for 40600) ----
let recvLib = ethers.ZeroAddress, recvIsDefault = true;
try {
  [recvLib, recvIsDefault] = await evmEndpoint.getReceiveLibrary(lz.evmReceiver, SRC_EID);
} catch {
  console.log("getReceiveLibrary reverts: no receive library for EID", SRC_EID, "yet");
}
if (recvLib.toLowerCase() !== EVM_RECEIVE_ULN.toLowerCase() || recvIsDefault) {
  try {
    const tx = await evmEndpoint.setReceiveLibrary(lz.evmReceiver, SRC_EID, EVM_RECEIVE_ULN, 0);
    const receipt = await tx.wait();
    lz.evmSetReceiveLibraryTx = receipt.hash; save();
    console.log("setReceiveLibrary tx", receipt.hash);
  } catch (e) {
    // LZ_UnsupportedEid (0x391daaa4): no default library for 40600 on
    // Base Sepolia yet. Record and continue: the Stellar send is real,
    // delivery is blocked on LayerZero enabling this pathway.
    lz.evmReceiveConfigBlocked = `setReceiveLibrary reverted ${e.data ?? e.shortMessage} (LZ_UnsupportedEid for EID ${SRC_EID} on Base Sepolia; no default send/receive library)`;
    save();
    console.log("BLOCKED (delivery only):", lz.evmReceiveConfigBlocked);
  }
} else console.log("receive library already pinned");

const ulnConfigType = "tuple(uint64 confirmations,uint8 requiredDVNCount,uint8 optionalDVNCount,uint8 optionalDVNThreshold,address[] requiredDVNs,address[] optionalDVNs)";
let evmConfigOk = false;
try {
  const raw = await evmEndpoint.getConfig(lz.evmReceiver, EVM_RECEIVE_ULN, SRC_EID, 2);
  const [decoded] = ethers.AbiCoder.defaultAbiCoder().decode([ulnConfigType], raw);
  evmConfigOk = Number(decoded.confirmations) === CONFIRMATIONS
    && decoded.requiredDVNs.length === 1
    && decoded.requiredDVNs[0].toLowerCase() === EVM_DVN.toLowerCase();
  console.log("evm receive ULN config", JSON.stringify(decoded, (k, v) => typeof v === "bigint" ? v.toString() : v));
} catch (e) {
  console.log("evm receive ULN config not set yet:", e.shortMessage ?? e.message);
}
if (!evmConfigOk && !lz.evmReceiveConfigBlocked) {
  const config = ethers.AbiCoder.defaultAbiCoder().encode([ulnConfigType], [[
    CONFIRMATIONS, 1, 0, 0, [EVM_DVN], [],
  ]]);
  const tx = await evmEndpoint.setConfig(lz.evmReceiver, EVM_RECEIVE_ULN, [
    { eid: SRC_EID, configType: 2, config },
  ]);
  const receipt = await tx.wait();
  lz.evmSetConfigTx = receipt.hash; save();
  console.log("evm setConfig (receive ULN) tx", receipt.hash);
}

// ---- 5. Quote + send ----
const quote = await simulate(lz.adapter, "quote_message",
  [scU32(DST_EID), scBytes(message), scBytes(options)], deployerAddr);
if (quote.error) throw new Error("quote failed: " + quote.error);
const nativeFee = BigInt(quote.value.native_fee);
console.log(`quote: native_fee ${nativeFee} stroops (${Number(nativeFee) / 1e7} XLM), zro_fee ${quote.value.zro_fee}`);

if (lz.sendTx && !forceSend) {
  console.log("send already recorded", lz.sendTx, "guid", lz.guid, "(--force-send to repeat)");
} else {
  const { hash, value } = await invoke(deployer, lz.adapter, "send_message",
    [scAddress(deployerAddr), scU32(DST_EID), scBytes(message), scBytes(options), scI128(nativeFee * 2n)],
    "adapter send_message -> Base Sepolia");
  Object.assign(lz, {
    srcEid: SRC_EID, dstEid: DST_EID, endpoint: ENDPOINT, uln302: ULN302,
    executor: EXECUTOR, stellarDvn: STELLAR_DVN, evmEndpoint: EVM_ENDPOINT,
    evmReceiveUln302: EVM_RECEIVE_ULN, evmDvn: EVM_DVN, confirmations: CONFIRMATIONS,
    message: message.toString(), options: "0x" + options.toString("hex"),
    sendTx: hash,
    guid: "0x" + Buffer.from(value.guid).toString("hex"),
    nonce: Number(value.nonce),
    nativeFeeStroops: Number(value.fee.native_fee),
    zroFee: Number(value.fee.zro_fee),
    sentAt: new Date().toISOString(),
  });
  save();
  console.log("SENT tx", hash, "guid", lz.guid, "nonce", lz.nonce, "fee stroops", lz.nativeFeeStroops);
}

// ---- 6. Verify on Stellar RPC + poll delivery ----
const { server } = await import("./lib.mjs");
const txResult = await server.getTransaction(lz.sendTx);
console.log("stellar tx status", txResult.status, "ledger", txResult.ledger);
const sentCount = await simulate(lz.adapter, "sent_count", [], deployerAddr);
const lastGuid = await simulate(lz.adapter, "last_guid", [], deployerAddr);
console.log("adapter sent_count", sentCount.value?.toString(),
  "last_guid", lastGuid.value ? "0x" + Buffer.from(lastGuid.value).toString("hex") : null);
const outbound = await simulate(ENDPOINT, "outbound_nonce",
  [scAddress(lz.adapter), scU32(DST_EID), scBytes(receiverPeer)], deployerAddr);
console.log("endpoint outbound_nonce", outbound.value?.toString());

async function scanStatus() {
  for (const base of ["https://scan-testnet.layerzero-api.com", "https://scan.layerzero-api.com"]) {
    try {
      const res = await fetch(`${base}/v1/messages/tx/${lz.sendTx}`);
      if (res.ok) return { base, body: await res.json() };
    } catch { /* scan is best-effort */ }
  }
  return null;
}

const deadline = Date.now() + waitSeconds * 1000;
for (;;) {
  const count = await receiver.receivedCount();
  const guid = await receiver.lastGuid();
  console.log(`receiver receivedCount ${count} lastGuid ${guid}`);
  if (count > 0n && guid.toLowerCase() === lz.guid.toLowerCase()) {
    lz.delivered = true;
    lz.deliveredMessage = Buffer.from((await receiver.lastMessage()).slice(2), "hex").toString();
    save();
    console.log("DELIVERED on Base Sepolia, message:", lz.deliveredMessage);
    break;
  }
  const scan = await scanStatus();
  if (scan) console.log("layerzero scan", scan.base, JSON.stringify(scan.body).slice(0, 500));
  if (Date.now() > deadline) {
    console.log(`not delivered within ${waitSeconds}s; message is sent on Stellar, delivery pending DVN/executor`);
    break;
  }
  await new Promise((r) => setTimeout(r, 15000));
}
console.log("layerzero record:", JSON.stringify(lz, null, 2));
