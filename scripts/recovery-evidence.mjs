// Live timelocked-recovery evidence: propose, prove early execution is
// blocked on-chain (RecoveryTooEarly #27), then cancel. Execution after
// the 48h delay is covered by contract tests; waiting 48h on testnet
// would not prove more than the unit test with a real SAC transfer.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ROOT, getDeployer, adminKeys, invokeAdmin, invokeAdminExpectFail, simulate, simulateRaw, scAddress, scBytes, scU64, scI128 } from "./lib.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const router = d.contracts.router;
const deployer = await getDeployer();
const recipient = deployer.publicKey();
const amount = 1_000_000; // 0.1 USDC, never moves in this evidence run

const proposed = await invokeAdmin(router, "propose_recovery",
  [scAddress(recipient), scI128(amount)], "recovery propose");
const proposalId = Number(proposed.value);
const stored = await simulate(router, "get_recovery", [scU64(proposalId)], recipient);
const executeAfter = Number(stored.value.execute_after);
console.log("proposal", proposalId, "execute_after", executeAfter);

// Treasurer signs the exact stored proposal; early execution must still fail.
const treasurer = JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys/treasurer.json"), "utf8"));
const parts = [Buffer.from("ROUTER:RECOVERY:V1")];
const idb = Buffer.alloc(8); idb.writeBigUInt64BE(BigInt(proposalId)); parts.push(idb);
parts.push(Buffer.from(recipient));
const amt = Buffer.alloc(16); amt.writeBigUInt64BE(BigInt(amount), 8); parts.push(amt);
const after = Buffer.alloc(8); after.writeBigUInt64BE(BigInt(executeAfter)); parts.push(after);
const sig = ml_dsa65.sign(Buffer.concat(parts), Buffer.from(treasurer.secretKey, "hex"));
const footprint = await simulateRaw(adminKeys().account, router, "propose_recovery", [scAddress(recipient), scI128(amount)]);
const early = await invokeAdminExpectFail(router, "execute_recovery",
  [scU64(proposalId), scBytes(Buffer.from(sig))], "recovery execute too early", footprint);
if (!/27|RecoveryTooEarly/.test(early.simError ?? "")) {
  throw new Error(`early recovery did not fail with #27: ${early.simError}`);
}
const cancelled = await invokeAdmin(router, "cancel_recovery",
  [scU64(proposalId)], "recovery cancel");

d.recovery = {
  delaySecs: 172800,
  rule: "admin (2-of-2 multisig) proposes, 48h public timelock, execution needs admin authorization plus treasurer ML-DSA-65 signature over exact proposal; admin can cancel any time before execution; no instant or single-key withdraw",
  proposalId, recipient, amountStroops: amount, executeAfter,
  proposeTx: proposed.hash, earlyExecuteTx: early.hash,
  earlyExecuteError: "RecoveryTooEarly #27", cancelTx: cancelled.hash,
};
const rows = d.evidenceMatrix.rows;
function row(name, result, hash, detail) {
  const r = { name, result, hash, detail };
  const i = rows.findIndex((x) => x.name === name);
  if (i >= 0) rows[i] = r; else rows.push(r);
}
row("recovery propose (timelocked)", "PASS", proposed.hash,
  `proposal ${proposalId}, 0.1 USDC to deployer, execute_after ${executeAfter} (48h delay), nothing moved`);
row("recovery execute before delay", "BLOCKED", early.hash,
  "RecoveryTooEarly #27 even with valid treasurer signature");
row("recovery cancel", "PASS", cancelled.hash, `proposal ${proposalId} cancelled before execution`);
d.evidenceMatrix.total = rows.length;
d.evidenceMatrix.pass = rows.filter((r) => r.result === "PASS").length;
d.evidenceMatrix.blocked = rows.filter((r) => r.result === "BLOCKED").length;
fs.writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
console.log(`recovery evidence recorded, matrix ${d.evidenceMatrix.total} rows`);
