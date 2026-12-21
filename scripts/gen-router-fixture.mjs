// Generates ML-DSA-65 test fixtures (public keys + signatures only, no secrets
// committed) for router contract tests. Seeds are fixed test seeds.
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import fs from "fs";
function reportMessage(epoch, valuation, commitmentHex, attestorId) {
  const parts = [Buffer.from("ROUTER:REPORT:V1")];
  const e = Buffer.alloc(8); e.writeBigUInt64BE(BigInt(epoch)); parts.push(e);
  const v = Buffer.alloc(16); v.writeBigInt64BE(BigInt(valuation) >> 64n, 0); v.writeBigUInt64BE(BigInt(valuation) & ((1n<<64n)-1n), 8); parts.push(v);
  parts.push(Buffer.from(commitmentHex, "hex"));
  const a = Buffer.alloc(4); a.writeUInt32BE(attestorId); parts.push(a);
  const r = Buffer.alloc(4); r.writeUInt32BE(10000); parts.push(r);
  return Buffer.concat(parts);
}
const commitment = "ab".repeat(32);
const attestor = ml_dsa65.keygen(new Uint8Array(32).fill(11));
const treasurer = ml_dsa65.keygen(new Uint8Array(32).fill(22));
const msg = reportMessage(1, 10000000, commitment, 1);
const sig = ml_dsa65.sign(msg, attestor.secretKey);
console.log("msg len", msg.length, "verify", ml_dsa65.verify(sig, msg, attestor.publicKey));
fs.writeFileSync(new URL("../contracts/router/tests/router_fixture.json", import.meta.url), JSON.stringify({
  attestor_pk: Buffer.from(attestor.publicKey).toString("hex"),
  treasurer_pk: Buffer.from(treasurer.publicKey).toString("hex"),
  report_sig: Buffer.from(sig).toString("hex"),
  possession_sig: Buffer.from(ml_dsa65.sign(Buffer.concat([Buffer.from("SCRUB:ATTESTOR:REGISTER:V1"), Buffer.from([0,0,0,1]), Buffer.from(attestor.publicKey)]), attestor.secretKey)).toString("hex"),
  commitment, epoch: 1, valuation_price: 10000000, attestor_id: 1,
}, null, 2));
console.log("written");
