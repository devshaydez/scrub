// One-command fresh testnet route for judges. No keys, no funds, no env:
//   cd scripts && npm ci && cd ../circuits && npm ci && cd .. && node scripts/live-route.mjs
// Creates a throwaway friendbot account, deploys fresh registry/quorum/router
// instances from the same on-chain wasm hashes as the headline deployment,
// generates throwaway ML-DSA-65 attestor/treasurer keys, buys testnet USDC
// on the SDEX, shows an over-cap route refused, then attests (2-of-2 here;
// headline uses 2-of-3) and routes 1 USDC through every gate into a real
// Circle CCTP burn to the headline Base Sepolia vault. Writes nothing to
// deployments.json; headline evidence is untouched. Testnet only.
import fs from "fs";
import path from "path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, PASSPHRASE, createContract, invoke, simulate, ensureReserveToken,
  scAddress, scBytes, scU32, scU64, scI128, scBool, scOption, scStruct, scVec,
  vkToScVal, proofToScVal, signersScVal,
} from "./lib.mjs";
import { generateReservesProof, computeReservesCommitment } from "../circuits/lib/scrub-zk.mjs";
import { reportMessage, routeMessage, REPORT_BASE, DEFAULT_MAX_TOTAL_AMOUNT } from "./messages.mjs";

const d = JSON.parse(fs.readFileSync(path.join(ROOT, "deployments.json"), "utf8"));
const WASM = d.artifactHashes.wasm;
const VAULT = process.env.DEMO_VAULT || d.evmVaultV2;
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const CCTP_MESSENGER = "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP";
const REFLECTOR = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const txLink = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

// Throwaway admin, friendbot funded. Secret never leaves this process.
const admin = StellarSdk.Keypair.random();
console.log("throwaway admin", admin.publicKey());
const fb = await (await fetch(`https://friendbot.stellar.org/?addr=${admin.publicKey()}`)).json();
if (!fb.successful) throw new Error("friendbot failed");
console.log("friendbot funded", txLink(fb.hash));

const attestors = [1, 2].map((id) => ({ id, ...ml_dsa65.keygen() }));
const treasurer = ml_dsa65.keygen();

const guardian = StellarSdk.Keypair.random();
const initialAttestors = attestors.map((a) => scStruct({
  attestor_id: scU32(a.id),
  public_key: scBytes(Buffer.from(a.publicKey)),
  possession_sig: scBytes(Buffer.from(ml_dsa65.sign(
    Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0, 0, 0, a.id]), Buffer.from(a.publicKey)]),
    a.secretKey))),
}));
const registry = (await createContract(admin, WASM.attestorRegistry,
  [scAddress(admin.publicKey()), scAddress(guardian.publicKey()), scU64(172800), scVec(initialAttestors)], "registry")).contractId;
const quorum = (await createContract(admin, WASM.quorum, [scAddress(admin.publicKey()), scAddress(guardian.publicKey()), scU64(172800), scStruct({
  reflector: scAddress(REFLECTOR),
  redstone: scAddress("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3"),
  chainlink: scAddress("CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4"),
  chainlink_data_id: scBytes(Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000", "hex")),
  dia: scOption(scAddress("CAEDPEZDRCEJCF73ASC5JGNKCIJDV2QJQSW6DJ6B74MYALBNKCJ5IFP4")),
  pyth_verifier: scOption(scAddress("CAYFT5JE3UQTKT4Q6ZOZK4FXVYVT6RE3MFC7STA4UB6WAEGBT65MRU52")),
  max_staleness_secs: scU64(10800), chainlink_max_staleness_secs: scU64(90000),
  max_deviation_bps: scU32(50), peg_band_bps: scU32(100), peg_max_staleness_secs: scU64(43200),
})], "quorum")).contractId;
const reserveAccount = StellarSdk.Keypair.random();
const reserve = await ensureReserveToken(admin, reserveAccount);
const vk = JSON.parse(fs.readFileSync(path.join(ROOT, "circuits/reserves/verification_key.json"), "utf8"));
const router = (await createContract(admin, WASM.router, [scStruct({
  admin: scAddress(admin.publicKey()), registry: scAddress(registry), quorum: scAddress(quorum),
  treasurer_pk: scBytes(Buffer.from(treasurer.publicKey)), usdc_sac: scAddress(USDC_SAC),
  cctp_messenger: scAddress(CCTP_MESSENGER), vk: vkToScVal(vk),
  max_route_amount: scI128(1_000_000_000), attestation_ttl_secs: scU64(Number(process.env.ATTEST_TTL_SECS || 3600)),
  cctp_max_fee: scI128(600_000), attestor_threshold: scU32(2), recovery_delay_secs: scU64(172800),
  guardian: scAddress(guardian.publicKey()), admin_delay_secs: scU64(172800),
  initial_dest_domain: scU32(6),
  initial_vault: scBytes(Buffer.concat([Buffer.alloc(12), Buffer.from(VAULT.slice(2), "hex")])),
  reserve_token: scAddress(reserve.tokenId), reserve_account: scAddress(reserve.account),
  reserve_decimals: scU32(reserve.decimals),
})], "router")).contractId;
console.log("fresh router", router);

// Fund router: trustline, SDEX path payment XLM -> 2 USDC, SAC transfer 1.1.
async function classic(ops, label) {
  const account = await horizon.loadAccount(admin.publicKey());
  let b = new StellarSdk.TransactionBuilder(account, { fee: "100000", networkPassphrase: PASSPHRASE });
  for (const op of ops) b = b.addOperation(op);
  const tx = b.setTimeout(120).build();
  tx.sign(admin);
  const res = await horizon.submitTransaction(tx);
  console.log(label, txLink(res.hash));
  return res.hash;
}
const usdc = new StellarSdk.Asset("USDC", USDC_ISSUER);
await classic([StellarSdk.Operation.changeTrust({ asset: usdc })], "USDC trustline");
await classic([StellarSdk.Operation.pathPaymentStrictReceive({
  sendAsset: StellarSdk.Asset.native(), sendMax: "500", destination: admin.publicKey(),
  destAsset: usdc, destAmount: process.env.BUY_USDC || "2", path: [],
})], "SDEX XLM -> 2 USDC");
await invoke(admin, USDC_SAC, "transfer",
  [scAddress(admin.publicKey()), scAddress(router), scI128(Number(process.env.FUND_STROOPS || 11_000_000))], "fund router USDC");

// Attest: live Reflector BTC/USD valuation, ZK reserves proof, 2 ML-DSA sigs.
const asset = StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC")]);
const price = await simulate(REFLECTOR, "lastprice", [asset], admin.publicKey());
if (price.error) throw new Error("Reflector read failed: " + price.error);
const valuation = BigInt(price.value.price) / 10_000_000n;
const REPORT = { ...REPORT_BASE, salt: String(Date.now()), epoch: "1", min_ratio_bps: "15000", max_total_amount: DEFAULT_MAX_TOTAL_AMOUNT };
const commitment = Buffer.from(BigInt(await computeReservesCommitment(REPORT)).toString(16).padStart(64, "0"), "hex");
const { proof, publicSignals } = await generateReservesProof(REPORT);
const signers = attestors.map((a) => ({
  id: a.id, publicKeyHex: Buffer.from(a.publicKey).toString("hex"),
  signature: ml_dsa65.sign(reportMessage(router, 1, valuation, commitment, a.id, 15000, DEFAULT_MAX_TOTAL_AMOUNT), a.secretKey),
}));
const attest = await invoke(admin, router, "submit_attestation", [
  signersScVal(signers),
  scStruct({ epoch: scU64(1), valuation_price: scI128(valuation), commitment: scBytes(commitment), min_ratio_bps: scU32(15000), max_total_amount: scI128(DEFAULT_MAX_TOTAL_AMOUNT) }),
  proofToScVal(proof),
  scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex")))),
], "submit_attestation (ZK proof + 2 ML-DSA-65)");
const attestationId = Buffer.from(attest.value);
console.log("attestation_id", attestationId.toString("hex"));

const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(VAULT.slice(2), "hex")]);
function routeArgs(amount, nonce) {
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const msg = routeMessage(router, amount, 6, vault32, nonce, expiry, attestationId, 0);
  return [scBytes(attestationId),
    scStruct({ amount: scI128(amount), dest_domain: scU32(6), vault: scBytes(vault32),
      nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(0) }),
    scBytes(Buffer.from(ml_dsa65.sign(msg, treasurer.secretKey)))];
}

// Refused first: over the 100 USDC policy cap, simulation only.
const refused = await simulate(router, "route", routeArgs(2_000_000_000, 99), admin.publicKey());
console.log("REFUSED over-cap route:", refused.error ? "blocked as expected" : "NOT BLOCKED");
if (!refused.error) throw new Error("over-cap route was not refused");

if (process.env.SAVE_DEMO) {
  fs.mkdirSync(path.join(ROOT, ".keys"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, ".keys/demo.json"), JSON.stringify({
    stellarSecret: admin.secret(), treasurerSecretHex: Buffer.from(treasurer.secretKey).toString("hex"),
    // Attestor secrets: the hosted break-it actions sign replay /
    // under-collateralized reports with these (env DEMO_ATTESTOR1_SK /
    // DEMO_ATTESTOR2_SK; public keys are derived, never stored).
    attestor1SecretHex: Buffer.from(attestors[0].secretKey).toString("hex"),
    attestor2SecretHex: Buffer.from(attestors[1].secretKey).toString("hex"),
    router, registry, quorum, reserveToken: reserve.tokenId, reserveAccount: reserve.account, reserveAccountSecret: reserveAccount.secret(), attestationId: attestationId.toString("hex"), vault: VAULT,
    attestTx: attest.hash, note: "hosted demo sandbox, testnet only",
  }, null, 2), { mode: 0o600 });
  console.log("demo sandbox saved to .keys/demo.json router", router);
  process.exit(0);
}
// Real route: 1 USDC through every gate into a CCTP burn.
const route = await invoke(admin, router, "route", routeArgs(10_000_000, 1), "route 1 USDC via CCTP (real burn)");
const routeId = Buffer.from(route.value).toString("hex");
console.log("route_id", routeId);
console.log("burn tx", txLink(route.hash));

// Circle Iris attestation status for the burn (mint is forwarded to vault).
let iris = "pending";
for (let i = 0; i < 30 && iris !== "complete"; i++) {
  await new Promise((r) => setTimeout(r, 10000));
  try {
    const out = await (await fetch(`https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${route.hash}`)).json();
    iris = out.messages?.[0]?.status ?? iris;
  } catch { /* keep polling */ }
  console.log("iris", iris);
}
console.log(`RESULT: fresh route complete. router=${router} attest=${attest.hash} burn=${route.hash} routeId=${routeId} iris=${iris}`);
console.log("Headline deployments.json untouched; this was your own throwaway instance.");

process.exit(0);
