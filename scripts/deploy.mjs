// Fresh Scrub deployment: Stellar testnet registry/quorum/router (no
// mock-rails, no spike) + Axelar/LayerZero adapters, Base Sepolia position
// verifier + ScrubVaultV2 + Axelar receiver, Arbitrum Sepolia LayerZero
// receiver. Writes a fresh deployments.json (headlineRoute first) and
// records wasm hashes + EVM bytecode/runtime code hashes for `scrub verify`.
// Resumable: existing entries in a fresh deployments.json are kept.
// Usage: node scripts/deploy.mjs [--fresh]   (--fresh starts a new record)
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ethers } from "ethers";
import {
  ROOT, getDeployer, ensureAdminAccounts, ensureReserveToken, reserveKey, uploadWasm, createContract, invoke, simulate,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scOption, scStruct, scVec, vkToScVal,
} from "./lib.mjs";
import { compileAll } from "../evm/scripts/compile.mjs";

const WASM_DIR = path.join(ROOT, "target/wasm32v1-none/release");
const ORACLES = {
  reflector: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  redstone: "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",
  chainlink: "CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4",
  chainlinkBtcUsdDataId: "01a0b4d920000332000000000000000000000000000000000000000000000000",
  dia: "CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4",
  pythVerifier: "CAYFT5JE3UQTKT4Q6ZOZK4FXVYVT6RE3MFC7STA4UB6WAEGBT65MRU52",
};
const CCTP_MESSENGER = "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const AXELAR_GATEWAY_STELLAR = "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3";
const AXELAR_GAS_STELLAR = "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV";
const AXELAR_GATEWAY_BASE = "0xe432150cce91c13a887f7D836923d5597adD8E31";
const LZ_ENDPOINT_STELLAR = "CALTBA5S6GRJEHAXFP45LGGLKWWAF7HTZCPNUBUJF2HWWRRLQNV35AIV";
const LZ_ENDPOINT_ARB = "0x6edce65403992e310a62460808c4b910d972f10f";
const BASE_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AAVE_POOL = "0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b";

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployer = await getDeployer();
console.log("deployer", deployer.publicKey());
// Admin is a 2-of-2 Stellar multisig account; guardian is a separate
// veto-only key. Deployer only pays fees and deploys.
const adminAccounts = await ensureAdminAccounts();
const admin = adminAccounts.admin;
const guardian = adminAccounts.guardian;
const ADMIN_DELAY_SECS = 172800;

let d;
if (!process.argv.includes("--fresh") && fs.existsSync(deploymentsPath)) {
  d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
  if (!d.freshDeploy) throw new Error("deployments.json is not a fresh record; pass --fresh to start one (v1 record is deployments.v1.json)");
} else {
  d = {
    headlineRoute: {},
    network: "testnet",
    freshDeploy: { startedAtUtc: new Date().toISOString(), note: "Fresh redeploy 2026-12-28 with on-chain reserve check (ReserveShortfall #34, externally issued Circle USDC priced by fresh USDC/USD peg readings) on top of closing attestation holes: proved attestation total cap (AttestationCapExceeded #32, cap proved <= liabilities in circuit), new epoch revokes old attestation (AttestationRevoked #33), ML-DSA-65 signatures bound to network and router (V2 messages), burn tx return value checked against routeId before credit. On top of hygiene round (allowlist TTL extension on route read, attestor overwrite rejected AttestorExists #31, treasurer rotation proof-of-possession signature, two-step accept_admin on router/quorum/registry, constructor and cap/fee bounds) on top of admin hardening: loosening changes timelocked 48h with guardian veto (AdminChangeTooEarly #29, AdminChangeTimelocked #30), admin is a 2-of-2 Stellar multisig account, initial attestors/allowlist fixed in constructors; plus timelocked recovery, epoch monotonicity, reserve ratio floor; no mock-rails, no spike. Previous deployment record: deployments.v1.json (tag v1-final)." },
    contracts: {}, txs: {}, attacks: [], deployer: admin, cpu: {},
    artifactHashes: { wasm: {}, evmBytecodeSha256: {}, evmRuntimeCodeSha256: {} },
    gates: {}, oracles: {}, axelar: {}, layerzero: { arbSepolia: {} },
    yield: {}, evidenceMatrix: { updated: new Date().toISOString().slice(0, 10), rows: [] },
  };
}
const save = () => fs.writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
save();

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const cliKey = (role) => JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys", `${role}.json`), "utf8"));

async function deployStellar(name, wasmFile, constructorArgs) {
  if (d.contracts[name]) { console.log(name, "already", d.contracts[name]); return d.contracts[name]; }
  const wasmPath = path.join(WASM_DIR, wasmFile);
  const localHash = sha256(fs.readFileSync(wasmPath));
  const { wasmHash, txHash: uploadTx } = await uploadWasm(deployer, wasmPath, name);
  if (wasmHash !== localHash) throw new Error(`${name} wasm hash mismatch local ${localHash} chain ${wasmHash}`);
  const { contractId, txHash } = await createContract(deployer, wasmHash, constructorArgs, name);
  d.contracts[name] = contractId;
  d.txs[`deploy_${name}`] = txHash;
  d.txs[`upload_${name}`] = uploadTx;
  d.artifactHashes.wasm[name] = wasmHash;
  save();
  return contractId;
}

function quorumConfig(reflectorAddr) {
  return scStruct({
    reflector: scAddress(reflectorAddr),
    redstone: scAddress(ORACLES.redstone),
    chainlink: scAddress(ORACLES.chainlink),
    chainlink_data_id: scBytes(Buffer.from(ORACLES.chainlinkBtcUsdDataId, "hex")),
    dia: scOption(scAddress(ORACLES.dia)),
    pyth_verifier: scOption(scAddress(ORACLES.pythVerifier)),
    max_staleness_secs: scU64(10800),
    chainlink_max_staleness_secs: scU64(90000),
    max_deviation_bps: scU32(50),
    peg_band_bps: scU32(100),
    peg_max_staleness_secs: scU64(43200),
  });
}

const evmKey = process.env.DEPLOYER_PRIVATE_KEY
  ?? JSON.parse(fs.readFileSync(path.join(ROOT, ".keys/evm.json"), "utf8")).privateKey;
const base = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const arb = new ethers.JsonRpcProvider(process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc");
if ((await base.getNetwork()).chainId !== 84532n) throw new Error("Base RPC is not Base Sepolia");
if ((await arb.getNetwork()).chainId !== 421614n) throw new Error("Arb RPC is not Arbitrum Sepolia");
const baseWallet = new ethers.Wallet(evmKey, base);
const arbWallet = new ethers.Wallet(evmKey, arb);
console.log("evm deployer", baseWallet.address,
  "base ETH", ethers.formatEther(await base.getBalance(baseWallet.address)),
  "arb ETH", ethers.formatEther(await arb.getBalance(arbWallet.address)));
d.evmDeployer = baseWallet.address;

const artifacts = compileAll();
async function deployEvm(key, artifactName, wallet, provider, args) {
  if (d.evmDeploys?.[key]) { console.log(key, "already", d.evmDeploys[key].address); return d.evmDeploys[key]; }
  const artifact = artifacts[artifactName];
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const contract = await factory.deploy(...args);
  const receipt = await contract.deploymentTransaction().wait();
  const address = await contract.getAddress();
  const runtime = await provider.getCode(address);
  const rec = {
    address, deployTx: receipt.hash, block: receipt.blockNumber,
    bytecodeSha256: sha256(Buffer.from(artifact.bytecode.slice(2), "hex")),
    runtimeCodeSha256: sha256(Buffer.from(runtime.slice(2), "hex")),
  };
  d.evmDeploys ??= {};
  d.evmDeploys[key] = rec;
  d.artifactHashes.evmBytecodeSha256[key] = rec.bytecodeSha256;
  d.artifactHashes.evmRuntimeCodeSha256[key] = rec.runtimeCodeSha256;
  save();
  console.log(key, address, "tx", receipt.hash);
  return rec;
}

const pool = new ethers.Contract(AAVE_POOL, [
  "function getReserveData(address) view returns (tuple(uint256 configuration,uint128 liquidityIndex,uint128 currentLiquidityRate,uint128 variableBorrowIndex,uint128 currentVariableBorrowRate,uint128 currentStableBorrowRate,uint40 lastUpdateTimestamp,uint16 id,address aTokenAddress,address stableDebtTokenAddress,address variableDebtTokenAddress,address interestRateStrategyAddress,uint128 accruedToTreasury,uint128 unbacked,uint128 isolationModeTotalDebt))",
  "function getReservesList() view returns (address[])",
], base);
const reserves = await pool.getReservesList();
if (!reserves.some((a) => a.toLowerCase() === BASE_USDC.toLowerCase())) throw new Error("Circle USDC not in Aave legacy pool");
const reserve = await pool.getReserveData(BASE_USDC);
const bit = (n) => ((reserve.configuration >> BigInt(n)) & 1n) === 1n;
if (!bit(56) || bit(57) || bit(60)) throw new Error("Aave USDC reserve not supplyable");
console.log("Aave reserve ok aToken", reserve.aTokenAddress, "APR%", (Number(reserve.currentLiquidityRate) / 1e25).toFixed(4));

const verifier = await deployEvm("positionVerifier", "ScrubPositionVerifier", baseWallet, base, []);
const vault = await deployEvm("vault", "ScrubVaultV2", baseWallet, base,
  [BASE_USDC, baseWallet.address, verifier.address, AAVE_POOL]);
d.evmVault = vault.address;
d.evmVaultV2 = vault.address;
d.evmVaultNote = "fresh ScrubVaultV2, headline route vault";
d.destinationVaultDeploy = {
  status: "fresh deploy", vault: vault.address, vaultDeployTx: vault.deployTx,
  positionVerifier: verifier.address, positionVerifierDeployTx: verifier.deployTx,
};
d.yield = {
  status: "real, Aave v3 legacy market on Base Sepolia (testnet interest, not simulated)",
  venue: "Aave v3 legacy market, Base Sepolia",
  pool: AAVE_POOL,
  poolAddressesProvider: "0xd449FeD49d9C443688d6816fE6872F21402e41de",
  asset: BASE_USDC,
  assetNote: "Circle USDC (exact CCTP token). Aave's current official Base Sepolia market lists a faucet test token instead, so it cannot take CCTP-minted USDC; this legacy market lists Circle USDC.",
  aToken: reserve.aTokenAddress,
  reserveActive: true, reserveFrozen: false, reservePaused: false,
  supplyAprPctAtDeploy: (Number(reserve.currentLiquidityRate) / 1e25).toFixed(4),
  vaultV2: vault.address, vaultV2DeployTx: vault.deployTx,
  positionVerifier: verifier.address,
  simulatedYieldInV2: "disabled (accrueSimulatedYield reverts in ScrubVaultV2)",
};
save();

const initialAttestors = [1, 2, 3].map((id) => {
  const key = cliKey(id === 1 ? "attestor" : `attestor${id}`);
  const possession = ml_dsa65.sign(
    Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0, 0, 0, id]), Buffer.from(key.publicKey, "hex")]),
    Buffer.from(key.secretKey, "hex"));
  return scStruct({
    attestor_id: scU32(id),
    public_key: scBytes(Buffer.from(key.publicKey, "hex")),
    possession_sig: scBytes(Buffer.from(possession)),
  });
});
const registryId = await deployStellar("attestorRegistry", "scrub_attestor_registry.wasm",
  [scAddress(admin), scAddress(guardian), scU64(ADMIN_DELAY_SECS),
   scVec(initialAttestors)]);
const quorumId = await deployStellar("quorum", "scrub_quorum.wasm",
  [scAddress(admin), scAddress(guardian), scU64(ADMIN_DELAY_SECS), quorumConfig(ORACLES.reflector)]);
const treasurer = cliKey("treasurer");
const reserveCheck = await ensureReserveToken(deployer, reserveKey());
d.reserveCheck = reserveCheck; save();
const vk = JSON.parse(fs.readFileSync(path.join(ROOT, "circuits/reserves/verification_key.json"), "utf8"));
const routerId = await deployStellar("router", "scrub_router.wasm", [
  scStruct({
    admin: scAddress(admin),
    registry: scAddress(registryId),
    quorum: scAddress(quorumId),
    treasurer_pk: scBytes(Buffer.from(treasurer.publicKey, "hex")),
    usdc_sac: scAddress(USDC_SAC),
    cctp_messenger: scAddress(CCTP_MESSENGER),
    vk: vkToScVal(vk),
    max_route_amount: scI128(1_000_000_000),
    attestation_ttl_secs: scU64(3600),
    cctp_max_fee: scI128(600_000),
    attestor_threshold: scU32(2),
    recovery_delay_secs: scU64(172800),
    guardian: scAddress(guardian),
    admin_delay_secs: scU64(ADMIN_DELAY_SECS),
    initial_dest_domain: scU32(6),
    initial_vault: scBytes(Buffer.concat([Buffer.alloc(12), Buffer.from(vault.address.slice(2), "hex")])),
    reserve_token: scAddress(reserveCheck.tokenId),
    reserve_account: scAddress(reserveCheck.account),
    reserve_decimals: scU32(reserveCheck.decimals),
  }),
]);
const axelarAdapterId = await deployStellar("axelarAdapter", "scrub_axelar_adapter.wasm",
  [scAddress(deployer.publicKey()), scAddress(AXELAR_GATEWAY_STELLAR), scAddress(AXELAR_GAS_STELLAR), scAddress(XLM_SAC)]);
const lzAdapterId = await deployStellar("layerzeroAdapter", "scrub_layerzero_adapter.wasm",
  [scAddress(deployer.publicKey()), scAddress(LZ_ENDPOINT_STELLAR), scAddress(XLM_SAC)]);

const axelarReceiver = await deployEvm("axelarReceiver", "ScrubAxelarReceiver", baseWallet, base, [
  AXELAR_GATEWAY_BASE,
  ethers.keccak256(ethers.toUtf8Bytes("stellar-2026-q1-2")),
  ethers.keccak256(ethers.toUtf8Bytes(axelarAdapterId)),
]);
d.contracts.axelarReceiverBaseSepolia = axelarReceiver.address;
const lzReceiver = await deployEvm("layerzeroReceiver", "ScrubLayerZeroReceiver", arbWallet, arb, [LZ_ENDPOINT_ARB]);
d.contracts.layerzeroReceiverArbSepolia = lzReceiver.address;

d.axelar = {
  rail: "real Axelar GMP message approved and executed on Base Sepolia receiver, no tokens moved",
  sourceChain: "stellar-2026-q1-2",
  gateway: AXELAR_GATEWAY_STELLAR, gasService: AXELAR_GAS_STELLAR, xlmToken: XLM_SAC,
  adapter: axelarAdapterId, destinationChain: "base-sepolia",
  approvedGateway: AXELAR_GATEWAY_BASE,
  receiver: axelarReceiver.address, receiverDeployTx: axelarReceiver.deployTx,
  receiverGateway: AXELAR_GATEWAY_BASE,
  receiverTrustedSourceChain: "stellar-2026-q1-2",
  receiverTrustedSourceAddress: axelarAdapterId,
  executeDestination: axelarReceiver.address,
};
d.layerzero = {
  adapter: lzAdapterId,
  adapterWasmHash: d.artifactHashes.wasm.layerzeroAdapter,
  adapterDeployTx: d.txs.deploy_layerzeroAdapter,
  srcEid: 40600, dstEid: 40231,
  endpoint: LZ_ENDPOINT_STELLAR,
  uln302: "CCMLPCAWCPIIMXOHJJKU3NZLOFTT2O6QTB2UUFPN6SEHLK35QRHVKKMB",
  executor: "CCAVZ7ESAV3PDJ6PISRCXVZCXFFH4NGI7K7MVMZZDR33LC5AD3UPZATT",
  stellarDvn: "CB7EWGPRGD3R3CD2DIYIVXMOEFDINVBGBFFQLFMEMXFWJFJIMHA7ZLSA",
  evmEndpoint: LZ_ENDPOINT_ARB,
  confirmations: 1,
  arbSepolia: { ...(d.layerzero.arbSepolia ?? {}), receiver: lzReceiver.address, receiverDeployTx: lzReceiver.deployTx },
};
d.oracles = {
  valuationAsset: "BTC/USD", live: ["reflector", "redstone", "chainlink"],
  reflector: ORACLES.reflector, redstone: ORACLES.redstone,
  chainlinkProxy: ORACLES.chainlink, chainlinkBtcUsdDataId: ORACLES.chainlinkBtcUsdDataId,
  dia: "archived/unavailable 2026-12-18, reader kept, not in quorum",
  band: "archived/unavailable 2026-12-18",
  pyth: "reader kept, unverified, paid subscription required, not in quorum",
  pegGate: { asset: "USDC/USD", readers: ["reflector", "redstone"], bandBps: 100, maxStalenessSecs: 43200, chainlink: "no USDC/USD testnet feed found 2026-12-18" },
};
d.pegGate = {
  band: "USDC/USD 0.99-1.01 (100 bps)", readers: ["reflector", "redstone"],
  chainlink: "no USDC/USD testnet feed found, not in peg gate",
  pegMaxStalenessSecs: 43200, error: "PegBroken #19", quorum: quorumId, router: routerId,
};
save();

async function once(key, fn) {
  if (d.txs[key]) { console.log(key, "already", d.txs[key]); return; }
  const r = await fn();
  d.txs[key] = r.hash ?? r;
  save();
}
d.thresholdAttestors = { threshold: 2, attestors: [1, 2, 3], note: "2-of-3 distinct active attestors, fixed in registry constructor with possession proofs; adding/rotating later is timelocked with guardian veto" };
d.adminHardening = {
  adminMultisig: admin,
  adminSigners: adminAccounts.signers.map((x) => ({ key: x.key, weight: x.weight })),
  adminThresholds: adminAccounts.thresholds,
  guardian,
  adminDelaySecs: ADMIN_DELAY_SECS,
  note: "Admin is a 2-of-2 Stellar multisig account. Loosening changes (treasurer/attestor rotation or add, cap/fee/limit raises beyond deploy baseline, new vault/destination, admin/guardian rotation) are timelocked proposals the guardian can veto. Tightening is instant. Initial attestors, destination 6 and headline vault fixed in constructors.",
};
await once("layerzero_set_delegate", () =>
  invoke(deployer, lzAdapterId, "set_delegate", [scAddress(deployer.publicKey())], "lz adapter set_delegate(deployer)"));
d.layerzero.setDelegateTx = d.txs.layerzero_set_delegate;

const paused = await simulate(routerId, "paused", [], deployer.publicKey());
console.log("router paused:", paused.value);
d.freshDeploy.deployedAtUtc = new Date().toISOString();
save();
console.log("DEPLOY COMPLETE", JSON.stringify(d.contracts, null, 2));
console.log("wasm hashes", d.artifactHashes.wasm);
