import { simulate, getDeployer, scBytes, scU32 } from "./lib.mjs";
const src = (await getDeployer()).publicKey();
const CL = "CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4";
const base = Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000", "hex");
for (let start = 0x2c0; start < 0x3c0; start += 16) {
  const batch = [];
  for (let i = start; i < start + 16; i++) {
    const id = Buffer.from(base);
    id.writeUInt16BE(i, 6);
    batch.push(simulate(CL, "description", [scBytes(id)], src).then(r => [i, r.value || r.error]));
  }
  for (const [i, v] of await Promise.all(batch)) {
    if (v && !String(v).includes("Error")) console.log(i.toString(16), v);
  }
}
