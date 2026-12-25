import fs from "fs";
const d = JSON.parse(fs.readFileSync(new URL("../.keys/demo.json", import.meta.url), "utf8"));
Object.assign(process.env, { DEMO_STELLAR_SECRET: d.stellarSecret, DEMO_TREASURER_SK: d.treasurerSecretHex,
  DEMO_EVM_KEY: d.evmPrivateKey, DEMO_ROUTER: d.router, DEMO_ATTESTATION_ID: d.attestationId, DEMO_VAULT: d.vault });
const { default: handler, demoCommitment } = await import("../api/demo.js");
// Regression: commitments must be BN254 field elements or creditRoute
// reverts CommitmentNotFieldElement (0x1e5fac28).
const BN254_FIELD_PRIME =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
for (let i = 0; i < 100; i++) {
  const c = BigInt(demoCommitment(i.toString(16).padStart(64, "0")));
  if (c === 0n || c >= BN254_FIELD_PRIME) throw new Error("commitment out of field");
}
async function call(body) {
  let code = 200, out;
  await handler({ method: "POST", body, headers: {} },
    { status(c) { code = c; return this; }, json(o) { out = o; } });
  console.log(code, JSON.stringify(out));
  return out;
}
await call({ action: "refused" });
const r = await call({ action: "route" });
for (let i = 0; i < 20; i++) {
  await new Promise((x) => setTimeout(x, 10000));
  const s = await call({ action: "status", burnTx: r.burnTx, routeId: r.routeId });
  if (s.supplyTx) break;
}
