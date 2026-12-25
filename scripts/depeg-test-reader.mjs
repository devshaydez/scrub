// Live depeg evidence with a clearly labeled TEST peg reader (not a live
// oracle): deploy test reader returning USDC 0.95, a test quorum wired to
// it, and a test router; attest with 2-of-3, submit route, record the
// PegBroken #19 failed tx hash in the evidence matrix.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, getDeployer, uploadWasm, createContract, invoke, invokeExpectFail, simulateRaw,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scOption, scStruct, scVec, proofToScVal, signersScVal,
} from "./lib.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const save = () => fs.writeFileSync(deploymentsPath, JSON.stringify(deployments, null, 2) + "\n");
const deployer = await getDeployer();
const admin = deployer.publicKey();
const WASM_DIR = path.join(ROOT, "target/wasm32v1-none/release");

// BTC price near market at 14 decimals so valuation quorum can pass on
// RedStone+Chainlink; USDC 0.95 at 14 decimals.
const StellarSdk = await import("@stellar/stellar-sdk");
const { simulate } = await import("./lib.mjs");
const btcAsset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
const btcRead = await simulate("CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", "lastprice", [btcAsset], admin);
if (btcRead.error) throw new Error("Reflector BTC read failed: " + btcRead.error);
const btc14 = BigInt(btcRead.value.price);
console.log("test reader BTC set to live Reflector price (14 dec)", btc14.toString());
const usdc14 = 95_000_000_000_000n;
const readerUp = await uploadWasm(deployer, path.join(WASM_DIR, "scrub_test_peg_reader.wasm"), "test-peg-reader");
const reader = await createContract(deployer, readerUp.wasmHash,
  [scAddress(admin), scI128(btc14), scI128(usdc14)], "test-peg-reader");
console.log("TEST peg reader (not a live oracle)", reader.contractId, reader.txHash);

const quorumUp = await uploadWasm(deployer, path.join(WASM_DIR, "scrub_quorum.wasm"), "test-quorum");
const quorum = await createContract(deployer, quorumUp.wasmHash, [
  scAddress(admin), scAddress(admin), scU64(172800),
  scStruct({
    reflector: scAddress(reader.contractId),
    redstone: scAddress("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3"),
    chainlink: scAddress("CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4"),
    chainlink_data_id: scBytes(Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000", "hex")),
    dia: scOption(null),
    pyth_verifier: scOption(null),
    max_staleness_secs: scU64(10800),
    chainlink_max_staleness_secs: scU64(90000),
    max_deviation_bps: scU32(50),
    peg_band_bps: scU32(100),
    peg_max_staleness_secs: scU64(43200),
  }),
], "test-quorum");
console.log("test quorum", quorum.contractId, quorum.txHash);

const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const vk = JSON.parse(fs.readFileSync(path.join(ROOT, "circuits/reserves/verification_key.json"), "utf8"));
const { vkToScVal } = await import("./lib.mjs");
const routerUp = await uploadWasm(deployer, path.join(WASM_DIR, "scrub_router.wasm"), "test-router");
const router = await createContract(deployer, routerUp.wasmHash, [
  scStruct({
    admin: scAddress(admin),
    registry: scAddress(deployments.contracts.attestorRegistry),
    quorum: scAddress(quorum.contractId),
    treasurer_pk: scBytes(Buffer.from(treasurer.publicKey, "hex")),
    usdc_sac: scAddress("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"),
    cctp_messenger: scAddress("CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP"),
    vk: vkToScVal(vk),
    max_route_amount: scI128(1_000_000_000),
    attestation_ttl_secs: scU64(3600),
    cctp_max_fee: scI128(600_000),
    attestor_threshold: scU32(2), recovery_delay_secs: scU64(172800),
    guardian: scAddress(admin), admin_delay_secs: scU64(172800),
    initial_dest_domain: scU32(6),
    initial_vault: scBytes(Buffer.concat([Buffer.alloc(12), Buffer.from(deployments.evmVaultV2.slice(2), "hex")])),
  }),
], "test-router");
console.log("test router", router.contractId, router.txHash);


const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(deployments.evmVaultV2.slice(2), "hex")]);
const REPORT = {
  balances: ["500000", "400000", "300000", "200000", "100000", "50000", "25000", "25000"],
  liabilities: "1000000", salt: "12345678901234567890", epoch: "1", min_ratio_bps: "15000", // fresh test router: last_epoch is 0
};
function reportMessage(epoch, valuation, commitmentBuf, attestorId) {
  const e = Buffer.alloc(8); e.writeBigUInt64BE(BigInt(epoch));
  const v = Buffer.alloc(16);
  v.writeBigInt64BE(BigInt(valuation) >> 64n, 0);
  v.writeBigUInt64BE(BigInt(valuation) & ((1n << 64n) - 1n), 8);
  const a = Buffer.alloc(4); a.writeUInt32BE(attestorId);
  const r = Buffer.alloc(4); r.writeUInt32BE(15000);
  return Buffer.concat([Buffer.from("ROUTER:REPORT:V1"), e, v, commitmentBuf, a, r]);
}
function routeMessage(amount, destDomain, vaultBuf, nonce, expiry, attestationIdBuf) {
  const amt = Buffer.alloc(16);
  amt.writeBigInt64BE(BigInt(amount) >> 64n, 0);
  amt.writeBigUInt64BE(BigInt(amount) & ((1n << 64n) - 1n), 8);
  const d = Buffer.alloc(4); d.writeUInt32BE(destDomain);
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(nonce));
  const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(expiry));
  const rail = Buffer.alloc(4); rail.writeUInt32BE(0);
  return Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), amt, d, vaultBuf, n, x, attestationIdBuf, rail]);
}

const commitmentDec = await computeReservesCommitment(REPORT);
const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
const { proof, publicSignals } = await generateReservesProof(REPORT);
const valuation = btc14 / 10_000_000n;
const signers = [1, 2].map((id) => {
  const key = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys", id === 1 ? "attestor.json" : `attestor${id}.json`), "utf8"));
  return { id, publicKeyHex: key.publicKey, signature: ml_dsa65.sign(reportMessage(1, valuation, commitmentBuf, id), Buffer.from(key.secretKey, "hex")) };
});
const report = scStruct({ epoch: scU64(1), valuation_price: scI128(valuation), commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000) });
const signals = scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex"))));
const attest = await invoke(deployer, router.contractId, "submit_attestation",
  [signersScVal(signers), report, proofToScVal(proof), signals], "test attest 2-of-3");
const attestationId = Buffer.from(attest.value).toString("hex");
console.log("test attest tx", attest.hash, attestationId);

// Footprint from a route sim on the production router shape is not valid
// here; get footprint by temporarily setting peg reader to 1.00, sim, restore 0.95.
const fund = await invoke(deployer, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", "transfer",
  [scAddress(admin), scAddress(router.contractId), scI128(11_000_000)], "fund test router 1.1 USDC (footprint sim burn)");
await invoke(deployer, reader.contractId, "set_prices", [scI128(btc14), scI128(100_000_000_000_000n)], "test reader peg 1.00 for footprint");
const expiry = Math.floor(Date.now() / 1000) + 1800;
const idBuf = Buffer.from(attestationId, "hex");
const msg = routeMessage(10_000_000, 6, vault32, 1, expiry, idBuf);
const sig = ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex"));
const req = scStruct({ amount: scI128(10_000_000), dest_domain: scU32(6), vault: scBytes(vault32), nonce: scU64(1), expiry: scU64(expiry), rail: scU32(0) });
const routeArgs = [scBytes(idBuf), req, scBytes(Buffer.from(sig))];
const footprint = await simulateRaw(deployer, router.contractId, "route", routeArgs);
if (!footprint.transactionData) throw new Error("footprint sim failed: " + footprint.error);
await invoke(deployer, reader.contractId, "set_prices", [scI128(btc14), scI128(usdc14)], "test reader peg back to 0.95");
const r = await invokeExpectFail(deployer, router.contractId, "route", routeArgs, "depeg route (test reader 0.95)", footprint);
console.log("depeg route", r.hash, r.status, r.simError);

deployments.contracts.testPegReader = reader.contractId;
deployments.artifactHashes ??= { wasm: {} };
deployments.artifactHashes.wasm.testPegReader = readerUp.wasmHash;
deployments.artifactHashes.wasm.testQuorum = quorumUp.wasmHash;
deployments.artifactHashes.wasm.testRouter = routerUp.wasmHash;
deployments.testPegReader = {
  note: "TEST ONLY reader, not a live oracle; USDC fixed at 0.95 for depeg evidence, BTC set to live Reflector price",
  reader: reader.contractId, readerDeployTx: reader.txHash, readerWasmHash: readerUp.wasmHash,
  testQuorum: quorum.contractId, testQuorumDeployTx: quorum.txHash,
  testRouter: router.contractId, testRouterDeployTx: router.txHash,
  fundTestRouterTx: fund.hash,
  attestTx: attest.hash, depegRouteTx: r.hash, depegStatus: r.status,
};
deployments.evidenceMatrix ??= { rows: [] };
const rows = deployments.evidenceMatrix.rows;
const row = { name: "USDC depeg 0.95 (test reader)", result: r.status === "FAILED" ? "BLOCKED" : "NOT BLOCKED", hash: r.hash, detail: `PegBroken #19 via labeled test peg reader ${reader.contractId} returning 0.95; status=${r.status}; ${r.simError}` };
const i = rows.findIndex((x) => x.name === row.name);
if (i >= 0) rows[i] = row; else rows.push(row);
save();
if (r.status !== "FAILED") process.exit(1);
