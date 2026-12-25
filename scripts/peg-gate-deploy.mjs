// Historical one-off from the peg-gate round; superseded by deploy.mjs.
// Constructor shapes have since changed; do not run against current wasm.
// Redeploy quorum + router with the USDC/USD peg gate (Reflector +
// RedStone, 0.99-1.01 band, 12h peg staleness, fail closed PegBroken #19).
// Previous contract IDs are preserved in deployments.previousContracts;
// the earlier proven route evidence stays valid history.
import fs from "fs";
import path from "path";
import {
  ROOT, getDeployer, uploadWasm, createContract, invoke, simulate,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scOption, scStruct, vkToScVal,
} from "./lib.mjs";

const WASM_DIR = path.join(ROOT, "target/wasm32v1-none/release");
const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const save = () => fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
const deployer = await getDeployer();
const admin = deployer.publicKey();
console.log("deployer", admin);

deployments.previousContracts = {
  quorumPrePegGate: deployments.previousContracts?.quorumPrePegGate ?? deployments.contracts.quorum,
  routerPrePegGate: deployments.previousContracts?.routerPrePegGate ?? deployments.contracts.router,
  quorumBeforeMatrix: deployments.contracts.quorum,
  routerBeforeMatrix: deployments.contracts.router,
};

async function deploy(wasmFile, args, label) {
  const { wasmHash, txHash: uploadTx } = await uploadWasm(deployer, path.join(WASM_DIR, wasmFile), label);
  const { contractId, txHash } = await createContract(deployer, wasmHash, args, label);
  console.log(label, contractId, "deploy tx", txHash, "upload tx", uploadTx);
  return { contractId, txHash, uploadTx };
}

const quorum = await deploy("scrub_quorum.wasm", [
  scAddress(admin),
  scStruct({
    reflector: scAddress("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63"),
    redstone: scAddress("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3"),
    chainlink: scAddress("CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4"),
    chainlink_data_id: scBytes(Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000", "hex")),
    dia: scOption(scAddress("CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4")),
    pyth_verifier: scOption(scAddress("CAYFT5JE3UQTKT4Q6ZOZK4FXVYVT6RE3MFC7STA4UB6WAEGBT65MRU52")),
    max_staleness_secs: scU64(10800),
    chainlink_max_staleness_secs: scU64(90000),
    max_deviation_bps: scU32(50),
    peg_band_bps: scU32(100),
    peg_max_staleness_secs: scU64(43200),
  }),
], "quorum-peg-gate");
deployments.contracts.quorum = quorum.contractId;
deployments.txs.deploy_quorum_peg_gate = quorum.txHash;
save();

const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const vk = JSON.parse(fs.readFileSync(path.join(ROOT, "circuits/reserves/verification_key.json"), "utf8"));
const router = await deploy("scrub_router.wasm", [
  scStruct({
    admin: scAddress(admin),
    registry: scAddress(deployments.contracts.attestorRegistry),
    quorum: scAddress(quorum.contractId),
    treasurer_pk: scBytes(Buffer.from(treasurer.publicKey, "hex")),
    usdc_sac: scAddress("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"),
    cctp_messenger: scAddress("CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP"),
    mock_rails: scAddress(deployments.contracts.mockRails),
    vk: vkToScVal(vk),
    max_route_amount: scI128(1_000_000_000),
    attestation_ttl_secs: scU64(3600),
    cctp_max_fee: scI128(600_000), attestor_threshold: scU32(2), recovery_delay_secs: scU64(172800),
  }),
], "router-peg-gate");
deployments.contracts.router = router.contractId;
deployments.txs.deploy_router_peg_gate = router.txHash;
deployments.nextNonce = 1;
save();

// Allow Base Sepolia destination + Vault V2
const vaultEvm = deployments.evmVaultV2;
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(vaultEvm.slice(2), "hex")]);
let r = await invoke(deployer, router.contractId, "allow_destination", [scU32(6), scBool(true)], "allow_destination 6");
deployments.txs.allow_destination_peg_gate = r.hash;
r = await invoke(deployer, router.contractId, "allow_vault", [scBytes(vault32), scBool(true)], "allow_vault V2");
deployments.txs.allow_vault_peg_gate = r.hash;
deployments.pegGate = {
  band: "USDC/USD 0.99-1.01 (100 bps)",
  readers: ["reflector", "redstone"],
  chainlink: "no USDC/USD testnet feed found, not in peg gate",
  pegMaxStalenessSecs: 43200,
  error: "PegBroken #19",
  quorum: quorum.contractId,
  router: router.contractId,
};
save();

// Live quorum read incl. peg readings (valuation from Reflector BTC)
const StellarSdk = await import("@stellar/stellar-sdk");
const asset = StellarSdk.xdr.ScVal.scvVec([
  StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC"),
]);
const btc = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [asset], admin);
const valuation = BigInt(btc.value.price) / 10_000_000n;
const sim = await simulate(quorum.contractId, "read_quorum", [scI128(valuation)], admin);
console.log("read_quorum:", JSON.stringify(sim, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
deployments.pegGate.liveRead = JSON.parse(JSON.stringify(sim.value ?? sim, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
save();
console.log("PEG GATE DEPLOYED quorum", quorum.contractId, "router", router.contractId);
