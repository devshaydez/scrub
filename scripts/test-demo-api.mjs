import fs from "fs";
const d = JSON.parse(fs.readFileSync(new URL("../.keys/demo.json", import.meta.url), "utf8"));
Object.assign(process.env, { DEMO_STELLAR_SECRET: d.stellarSecret, DEMO_TREASURER_SK: d.treasurerSecretHex,
  DEMO_EVM_KEY: d.evmPrivateKey, DEMO_ROUTER: d.router, DEMO_ATTESTATION_ID: d.attestationId, DEMO_VAULT: d.vault,
  DEMO_ATTESTOR1_SK: d.attestor1SecretHex, DEMO_ATTESTOR2_SK: d.attestor2SecretHex,
  DEMO_TEST_ROUTER: d.testRouter, DEMO_TEST_ATTESTATION_ID: d.testAttestationId,
  DEMO_ATTEST_FOOTPRINT: JSON.stringify(d.attestFootprint),
  DEMO_ROUTE_FOOTPRINT: JSON.stringify(d.routeFootprint) });
const { default: handler, demoCommitment } = await import("../api/demo.js");
// Regression: commitments must be BN254 field elements or creditRoute
// reverts CommitmentNotFieldElement (0x1e5fac28).
const BN254_FIELD_PRIME =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
for (let i = 0; i < 100; i++) {
  const c = BigInt(demoCommitment(i.toString(16).padStart(64, "0")));
  if (c === 0n || c >= BN254_FIELD_PRIME) throw new Error("commitment out of field");
}
async function call(body, method = "POST") {
  let code = 200, out;
  const headers = {};
  await handler({ method, body, headers: {} },
    { status(c) { code = c; return this; }, json(o) { out = o; },
      setHeader(k, v) { headers[k] = v; }, end() {} });
  console.log(code, JSON.stringify(out));
  return { code, out, headers };
}
// CORS preflight (GitHub Pages calls the Vercel function cross-origin).
{
  const { code, headers } = await call({}, "OPTIONS");
  if (code !== 204 || headers["Access-Control-Allow-Origin"] !== "*") {
    throw new Error("CORS preflight failed");
  }
}
// Break-it actions submit real failing testnet txs, so they only run
// with --break (after setup-demo.mjs has saved attestor secrets and the
// depeg sandbox into .keys/demo.json).
if (process.argv.includes("--break")) {
  const expected = { "break-replay": "EpochReplay #24",
    "break-depeg": "PegBroken #19", "break-undercollat": "ReserveRatioTooLow #25" };
  for (const [action, error] of Object.entries(expected)) {
    const { code, out } = await call({ action });
    if (code !== 200 || out.blocked !== true || out.case !== action ||
        out.error !== error || !out.txHash || !out.explorerUrl?.includes(out.txHash)) {
      throw new Error(`${action} shape mismatch: ${JSON.stringify(out)}`);
    }
  }
  console.log("break-it actions OK");
  process.exit(0);
}
await call({ action: "refused" });
const r = (await call({ action: "route" })).out;
// Mismatched burnTx/routeId pair must be refused with nothing credited.
{
  const bad = (await call({ action: "status", burnTx: r.burnTx, routeId: "00".repeat(32) })).out;
  if (!bad.error || bad.creditTx || bad.complete) {
    throw new Error(`mismatched burn/route pair not refused: ${JSON.stringify(bad)}`);
  }
  console.log("mismatched burnTx/routeId refused, nothing credited");
}
for (let i = 0; i < 20; i++) {
  await new Promise((x) => setTimeout(x, 10000));
  const s = (await call({ action: "status", burnTx: r.burnTx, routeId: r.routeId })).out;
  if (s.supplyTx) break;
}
