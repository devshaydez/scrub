// Demo-owned depeg sandbox for the hosted 1-click break-it button.
// Reads .keys/demo.json (written by live-route.mjs SAVE_DEMO via
// setup-demo.mjs) and deploys, with the demo account as admin:
//   fresh attestor registry (same 2 demo attestors),
//   fresh quorum whose Reflector slot is the labeled 0.95 TEST peg
//     reader from deployments.json (not a live oracle; RedStone and
//     Chainlink stay real, so valuation quorum still needs 2-of-3),
//   fresh router (same demo treasurer + vault, 30-day attestation TTL),
// then attests epoch 1 with a real ZK reserves proof and verifies a
// 0.2 USDC route simulation is blocked with PegBroken #19.
// Saves testRouter/testAttestationId into .keys/demo.json. The hosted
// function then needs env DEMO_TEST_ROUTER + DEMO_TEST_ATTESTATION_ID
// (plus DEMO_ATTESTOR1_SK/DEMO_ATTESTOR2_SK for the other two attacks).
// Testnet only. Re-running is a no-op unless FORCE=1.
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, PASSPHRASE, createContract, invoke, simulate, simulateRaw,
  scAddress, scBytes, scU32, scU64, scI128, scOption, scStruct, scVec,
  vkToScVal, proofToScVal, signersScVal,
} from "./lib.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";

const demoPath = path.join(ROOT, ".keys/demo.json");
const demo = JSON.parse(fs.readFileSync(demoPath, "utf8"));
for (const k of ["stellarSecret", "treasurerSecretHex", "attestor1SecretHex",
  "attestor2SecretHex", "vault"]) {
  if (!demo[k]) throw new Error(`.keys/demo.json missing ${k}; run setup-demo.mjs first`);
}
if (demo.testRouter && demo.testAttestationId && process.env.FORCE !== "1") {
  console.log("depeg sandbox already set up, testRouter", demo.testRouter,
    "(FORCE=1 to redeploy)");
  process.exit(0);
}
const d = JSON.parse(fs.readFileSync(path.join(ROOT, "deployments.json"), "utf8"));
const WASM = d.artifactHashes.wasm;
const TEST_READER = d.testPegReader?.reader || d.contracts.testPegReader;
if (!TEST_READER) throw new Error("deployments.json has no testPegReader.reader");
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const CCTP_MESSENGER = "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP";
const REFLECTOR = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");

const admin = StellarSdk.Keypair.fromSecret(demo.stellarSecret);
const attestors = [demo.attestor1SecretHex, demo.attestor2SecretHex].map((hex, i) => {
  const secretKey = Buffer.from(hex, "hex");
  return { id: i + 1, secretKey, publicKey: ml_dsa65.getPublicKey(secretKey) };
});
const treasurerSk = Buffer.from(demo.treasurerSecretHex, "hex");
const guardian = StellarSdk.Keypair.random();
console.log("demo admin", admin.publicKey(), "test peg reader (0.95, test only)", TEST_READER);

const initialAttestors = attestors.map((a) => scStruct({
  attestor_id: scU32(a.id),
  public_key: scBytes(Buffer.from(a.publicKey)),
  possession_sig: scBytes(Buffer.from(ml_dsa65.sign(
    Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"),
      Buffer.from([0, 0, 0, a.id]), Buffer.from(a.publicKey)]),
    a.secretKey))),
}));
const registry = (await createContract(admin, WASM.attestorRegistry,
  [scAddress(admin.publicKey()), scAddress(guardian.publicKey()), scU64(172800),
   scVec(initialAttestors)], "demo test registry")).contractId;
const quorum = (await createContract(admin, WASM.quorum,
  [scAddress(admin.publicKey()), scAddress(guardian.publicKey()), scU64(172800), scStruct({
    reflector: scAddress(TEST_READER), // labeled 0.95 test reader, not a live oracle
    redstone: scAddress("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3"),
    chainlink: scAddress("CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4"),
    chainlink_data_id: scBytes(Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000", "hex")),
    dia: scOption(scAddress("CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4")),
    pyth_verifier: scOption(scAddress("CAYFT5JE3UQTKT4Q6ZOZK4FXVYVT6RE3MFC7STA4UB6WAEGBT65MRU52")),
    max_staleness_secs: scU64(10800), chainlink_max_staleness_secs: scU64(90000),
    max_deviation_bps: scU32(50), peg_band_bps: scU32(100), peg_max_staleness_secs: scU64(43200),
  })], "demo test quorum (0.95 test peg reader)")).contractId;
const vk = JSON.parse(fs.readFileSync(path.join(ROOT, "circuits/reserves/verification_key.json"), "utf8"));
const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(demo.vault.slice(2), "hex")]);
const router = (await createContract(admin, WASM.router, [scStruct({
  admin: scAddress(admin.publicKey()), registry: scAddress(registry), quorum: scAddress(quorum),
  treasurer_pk: scBytes(Buffer.from(ml_dsa65.getPublicKey(treasurerSk))),
  usdc_sac: scAddress(USDC_SAC), cctp_messenger: scAddress(CCTP_MESSENGER),
  vk: vkToScVal(vk), max_route_amount: scI128(1_000_000_000),
  attestation_ttl_secs: scU64(2592000), // 30 days, same as main demo sandbox
  cctp_max_fee: scI128(600_000), attestor_threshold: scU32(2),
  recovery_delay_secs: scU64(172800), guardian: scAddress(guardian.publicKey()),
  admin_delay_secs: scU64(172800), initial_dest_domain: scU32(6),
  initial_vault: scBytes(vault32),
})], "demo test router (depeg sandbox)")).contractId;
console.log("demo test router", router);

// Fund the test router with 0.5 USDC so it is a real prefunded sandbox
// (the depeg route itself is blocked before any transfer). Buy on the
// SDEX first if the demo account is short, like live-route.mjs.
async function classic(ops, label) {
  const account = await horizon.loadAccount(admin.publicKey());
  let b = new StellarSdk.TransactionBuilder(account, { fee: "100000", networkPassphrase: PASSPHRASE });
  for (const op of ops) b = b.addOperation(op);
  const tx = b.setTimeout(120).build();
  tx.sign(admin);
  const res = await horizon.submitTransaction(tx);
  console.log(label, res.hash);
}
const usdc = new StellarSdk.Asset("USDC", USDC_ISSUER);
const acct = await horizon.loadAccount(admin.publicKey());
const bal = acct.balances.find((x) => x.asset_code === "USDC" && x.asset_issuer === USDC_ISSUER);
if (!bal) await classic([StellarSdk.Operation.changeTrust({ asset: usdc })], "USDC trustline");
if (!bal || Number(bal.balance) < 0.6) {
  await classic([StellarSdk.Operation.pathPaymentStrictReceive({
    sendAsset: StellarSdk.Asset.native(), sendMax: "500", destination: admin.publicKey(),
    destAsset: usdc, destAmount: "2", path: [],
  })], "SDEX XLM -> 2 USDC");
}
await invoke(admin, USDC_SAC, "transfer",
  [scAddress(admin.publicKey()), scAddress(router), scI128(5_000_000)],
  "fund demo test router 0.5 USDC");

// Attest epoch 1: live Reflector BTC valuation (RedStone + Chainlink
// agree with it; the test reader's frozen BTC may not, 2-of-3 suffices),
// real ZK reserves proof, both demo attestor signatures.
const asset = StellarSdk.xdr.ScVal.scvVec(
  [StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
const price = await simulate(REFLECTOR, "lastprice", [asset], admin.publicKey());
if (price.error) throw new Error("Reflector read failed: " + price.error);
const valuation = BigInt(price.value.price) / 10_000_000n;
const REPORT = {
  balances: ["500000", "400000", "300000", "200000", "100000", "50000", "25000", "25000"],
  liabilities: "1000000", salt: String(Date.now()), epoch: "1", min_ratio_bps: "15000",
};
const commitment = Buffer.from(
  BigInt(await computeReservesCommitment(REPORT)).toString(16).padStart(64, "0"), "hex");
const { proof, publicSignals } = await generateReservesProof(REPORT);
const i128 = (v) => { const b = Buffer.alloc(16); b.writeBigInt64BE(BigInt(v) >> 64n, 0); b.writeBigUInt64BE(BigInt(v) & ((1n << 64n) - 1n), 8); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(v)); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
const signers = attestors.map((a) => ({
  id: a.id, publicKeyHex: Buffer.from(a.publicKey).toString("hex"),
  signature: ml_dsa65.sign(Buffer.concat([
    Buffer.from("ROUTER:REPORT:V1"), u64(1), i128(valuation), commitment,
    u32(a.id), u32(15000)]), a.secretKey),
}));
const attest = await invoke(admin, router, "submit_attestation", [
  signersScVal(signers),
  scStruct({ epoch: scU64(1), valuation_price: scI128(valuation),
    commitment: scBytes(commitment), min_ratio_bps: scU32(15000) }),
  proofToScVal(proof),
  scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex")))),
], "demo test submit_attestation (ZK proof + 2 ML-DSA-65)");
const attestationId = Buffer.from(attest.value).toString("hex");
console.log("demo test attestation_id", attestationId);


// Capture Soroban footprints for the hosted break-it actions. Error
// simulations carry no transactionData on this RPC, so a failing tx can
// only be submitted with a footprint captured from a succeeding
// simulation of the same call (the evidence-matrix pattern). Attest:
// real-proof submit_attestation sim against the demo router at a fresh
// epoch (never submitted). Route: valid route sim against the demo
// router, with footprint contract addresses remapped to the test
// router/quorum/registry and the labeled test peg reader, since the
// test-router route itself always fails at the peg gate.
async function captureFootprints() {
  const epoch = 999999;
  const fpReport = { ...REPORT, epoch: String(epoch), salt: String(Date.now()) };
  const fpCommitment = Buffer.from(
    BigInt(await computeReservesCommitment(fpReport)).toString(16).padStart(64, "0"), "hex");
  const fp = await generateReservesProof(fpReport);
  const fpSigners = attestors.map((a) => ({
    id: a.id, publicKeyHex: Buffer.from(a.publicKey).toString("hex"),
    signature: ml_dsa65.sign(Buffer.concat([
      Buffer.from("ROUTER:REPORT:V1"), u64(epoch), i128(valuation), fpCommitment,
      u32(a.id), u32(15000)]), a.secretKey),
  }));
  const attestSim = await simulateRaw(admin, demo.router, "submit_attestation", [
    signersScVal(fpSigners),
    scStruct({ epoch: scU64(epoch), valuation_price: scI128(valuation),
      commitment: scBytes(fpCommitment), min_ratio_bps: scU32(15000) }),
    proofToScVal(fp.proof),
    scVec(fp.publicSignals.map((x) => scBytes(Buffer.from(BigInt(x).toString(16).padStart(64, "0"), "hex")))),
  ]);
  if (!attestSim.transactionData) throw new Error("attest footprint sim failed: " + attestSim.error);
  const demoIdBuf = Buffer.from(demo.attestationId, "hex");
  const rNonce = Math.floor(Date.now() / 1000);
  const rExpiry = rNonce + 1800;
  const rMsg = Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), i128(2_000_000), u32(6),
    vault32, u64(rNonce), u64(rExpiry), demoIdBuf, u32(0)]);
  const routeSim = await simulateRaw(admin, demo.router, "route", [scBytes(demoIdBuf),
    scStruct({ amount: scI128(2_000_000), dest_domain: scU32(6), vault: scBytes(vault32),
      nonce: scU64(rNonce), expiry: scU64(rExpiry), rail: scU32(0) }),
    scBytes(Buffer.from(ml_dsa65.sign(rMsg, treasurerSk)))]);
  if (!routeSim.transactionData) throw new Error("route footprint sim failed: " + routeSim.error);
  const remap = new Map([[demo.router, router], [demo.quorum, quorum],
    [demo.registry, registry], [REFLECTOR, TEST_READER]]);
  const builder = new StellarSdk.SorobanDataBuilder(routeSim.transactionData.build());
  const remapKey = (key) => {
    const cd = key.contractData;
    if (!cd) return key;
    const addr = StellarSdk.Address.fromScAddress(cd.contract).toString();
    if (!remap.has(addr)) return key;
    return StellarSdk.xdr.LedgerKey.contractData(new StellarSdk.xdr.LedgerKeyContractData({
      contract: StellarSdk.Address.fromString(remap.get(addr)).toScAddress(),
      key: cd.key, durability: cd.durability,
    }));
  };
  const routeData = builder
    .setReadOnly(builder.getReadOnly().map(remapKey))
    .setReadWrite(builder.getReadWrite().map(remapKey))
    .build();
  return {
    attestFootprint: { data: attestSim.transactionData.build().toXDR("base64"),
      fee: String(attestSim.minResourceFee ?? 0) },
    routeFootprint: { data: routeData.toXDR("base64"),
      fee: String(routeSim.minResourceFee ?? 0) },
  };
}
const footprints = await captureFootprints();
console.log("captured break-it footprints (attest + route)");

Object.assign(demo, {
  ...footprints,
  testRegistry: registry, testQuorum: quorum, testRouter: router,
  testAttestationId: attestationId, testAttestTx: attest.hash,
  testPegReader: TEST_READER, testGuardianSecret: guardian.secret(),
});
fs.writeFileSync(demoPath, JSON.stringify(demo, null, 2), { mode: 0o600 });
console.log("saved testRouter/testAttestationId to .keys/demo.json");
console.log("hosting env to set: DEMO_ATTESTOR1_SK=attestor1SecretHex " +
  "DEMO_ATTESTOR2_SK=attestor2SecretHex DEMO_TEST_ROUTER=testRouter " +
  "DEMO_TEST_ATTESTATION_ID=testAttestationId DEMO_ATTEST_FOOTPRINT=attestFootprint " +
  "DEMO_ROUTE_FOOTPRINT=routeFootprint (JSON values in .keys/demo.json)");

// Verify the exact hosted break-depeg call shape is blocked at the peg
// gate (simulation only here; the button submits the failing tx).
const nonce = Math.floor(Date.now() / 1000);
const expiry = nonce + 1800;
const idBuf = Buffer.from(attestationId, "hex");
const msg = Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), i128(2_000_000), u32(6),
  vault32, u64(nonce), u64(expiry), idBuf, u32(0)]);
const sim = await simulate(router, "route", [scBytes(idBuf),
  scStruct({ amount: scI128(2_000_000), dest_domain: scU32(6), vault: scBytes(vault32),
    nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(0) }),
  scBytes(Buffer.from(ml_dsa65.sign(msg, treasurerSk)))], admin.publicKey());
console.log("depeg route simulation:", sim.error || "NOT BLOCKED");
if (!sim.error || !/#19/.test(sim.error)) {
  throw new Error("expected PegBroken #19 from depeg route simulation, got: " +
    (sim.error || "success"));
}
console.log("depeg sandbox ready: route blocked PegBroken #19 via 0.95 test reader");
