// Throwaway BTC testnet ownership proof demo. Honest label: this proves
// control of a freshly generated testnet key and checks its (zero)
// balance on a public explorer API. It is NOT a customer, NOT real
// reserves, and the key is discarded. It shows the shape of an
// address-ownership check a reserves attestor could run.
import { createHash, randomBytes } from "crypto";
import { ethers } from "ethers";

const priv = randomBytes(32);
const signingKey = new ethers.SigningKey("0x" + priv.toString("hex"));
const pub = Buffer.from(signingKey.compressedPublicKey.slice(2), "hex");
const hash160 = createHash("ripemd160").update(createHash("sha256").update(pub).digest()).digest();

// bech32 P2WPKH, testnet hrp "tb", witness v0
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}
function convertBits(data, from, to, pad = true) {
  let acc = 0, bits = 0; const out = [];
  for (const v of data) {
    acc = (acc << from) | v; bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & ((1 << to) - 1)); }
  }
  if (pad && bits > 0) out.push((acc << (to - bits)) & ((1 << to) - 1));
  return out;
}
const hrp = "tb";
const data = [0, ...convertBits(hash160, 8, 5)];
const hrpExpand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
const pm = polymod(hrpExpand.concat(data, [0, 0, 0, 0, 0, 0])) ^ 1;
const checksum = [0, 1, 2, 3, 4, 5].map((i) => (pm >> (5 * (5 - i))) & 31);
const address = hrp + "1" + data.concat(checksum).map((d) => CHARSET[d]).join("");

const message = `Scrub BTC ownership demo ${new Date().toISOString()} address ${address}`;
const digest = ethers.hashMessage(message);
const sig = signingKey.sign(digest);
const recovered = ethers.SigningKey.recoverPublicKey(digest, sig);
console.log("network: BTC testnet (throwaway key, discarded, no customer, no reserves)");
console.log("address:", address);
console.log("message:", message);
console.log("signature:", sig.serialized);
console.log("publicKey:", signingKey.compressedPublicKey);
console.log("signature verifies to same public key:", recovered === signingKey.publicKey);
try {
  const res = await fetch(`https://mempool.space/testnet/api/address/${address}`);
  const body = await res.json();
  const funded = body.chain_stats?.funded_txo_sum ?? 0;
  const spent = body.chain_stats?.spent_txo_sum ?? 0;
  console.log(`balance check (mempool.space testnet): ${funded - spent} sats confirmed`);
  console.log(`explorer: https://mempool.space/testnet/address/${address}`);
} catch (e) {
  console.log("balance check NETWORK UNREACHABLE:", e.message);
}
