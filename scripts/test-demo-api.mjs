import fs from "fs";
const d = JSON.parse(fs.readFileSync(new URL("../.keys/demo.json", import.meta.url), "utf8"));
Object.assign(process.env, { DEMO_STELLAR_SECRET: d.stellarSecret, DEMO_TREASURER_SK: d.treasurerSecretHex,
  DEMO_EVM_KEY: d.evmPrivateKey, DEMO_ROUTER: d.router, DEMO_ATTESTATION_ID: d.attestationId, DEMO_VAULT: d.vault });
const { default: handler } = await import("../api/demo.js");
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
