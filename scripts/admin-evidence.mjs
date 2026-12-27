// Live admin-hardening evidence: a stolen-admin style treasurer rotation
// is proposed by the 2-of-2 multisig admin, early execution is blocked
// on-chain (AdminChangeTooEarly #29), the separate guardian vetoes it,
// and execution after the veto is blocked (AdminChangeNotFound #28).
// Also proves an instant cap raise above baseline is refused
// (AdminChangeTimelocked #30) in simulation. Nothing loosens.
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  ROOT, getDeployer, adminKeys, invokeAdmin, invokeAdminExpectFail, invokeGuardian,
  simulate, simulateRaw, scBytes, scU64, scI128,
} from "./lib.mjs";
import { treasurerPossessionMessage } from "./messages.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const router = d.contracts.router;
const deployer = await getDeployer();

// Attacker treasurer key the stolen admin would install. Rotation
// proposals require proof of possession of the new key:
// ML-DSA-65 sign of the network- and router-bound possession message.
const attacker = ml_dsa65.keygen();
const possessionSig = ml_dsa65.sign(
  treasurerPossessionMessage(router, Buffer.from(attacker.publicKey)), attacker.secretKey);
const rotationArgs = [scBytes(Buffer.from(attacker.publicKey)), scBytes(Buffer.from(possessionSig))];
const proposed = await invokeAdmin(router, "propose_treasurer_rotation",
  rotationArgs, "admin propose treasurer rotation (attack)");
const proposalId = Number(proposed.value);
const stored = await simulate(router, "get_admin_change", [scU64(proposalId)], deployer.publicKey());
console.log("proposal", proposalId, "execute_after", Number(stored.value.execute_after));

const footprint = await simulateRaw(adminKeys().account, router, "propose_treasurer_rotation",
  rotationArgs);
const early = await invokeAdminExpectFail(router, "execute_admin_change",
  [scU64(proposalId)], "admin execute rotation too early", footprint);
if (!/29|AdminChangeTooEarly/.test(early.simError ?? "")) {
  throw new Error(`early execute did not fail with #29: ${early.simError}`);
}
const vetoed = await invokeGuardian(router, "veto_admin_change",
  [scU64(proposalId)], "guardian veto treasurer rotation");
const afterVeto = await invokeAdminExpectFail(router, "execute_admin_change",
  [scU64(proposalId)], "admin execute vetoed rotation", footprint);
if (!/28|AdminChangeNotFound/.test(afterVeto.simError ?? "")) {
  throw new Error(`vetoed execute did not fail with #28: ${afterVeto.simError}`);
}
// Instant loosening refused: cap above deploy baseline (100 USDC).
const capSim = await simulate(router, "set_max_route_amount", [scI128(2_000_000_000)], adminKeys().address);
if (!/30|AdminChangeTimelocked/.test(capSim.error ?? "")) {
  throw new Error(`instant cap raise not refused with #30: ${JSON.stringify(capSim)}`);
}
console.log("instant cap raise refused AdminChangeTimelocked #30 (simulation)");

d.adminHardening = {
  ...(d.adminHardening ?? {}),
  evidence: {
    proposalId,
    proposeTx: proposed.hash,
    earlyExecuteTx: early.hash, earlyExecuteError: "AdminChangeTooEarly #29",
    vetoTx: vetoed.hash,
    executeAfterVetoTx: afterVeto.hash, executeAfterVetoError: "AdminChangeNotFound #28",
    instantCapRaiseError: "AdminChangeTimelocked #30 (simulation)",
  },
};
const rows = d.evidenceMatrix.rows;
function row(name, result, hash, detail) {
  const r = { name, result, hash, detail };
  const i = rows.findIndex((x) => x.name === name);
  if (i >= 0) rows[i] = r; else rows.push(r);
}
row("admin propose treasurer rotation", "PASS", proposed.hash,
  `proposal ${proposalId} by 2-of-2 multisig admin, 48h timelock, nothing changed yet`);
row("admin execute rotation before delay", "BLOCKED", early.hash,
  "AdminChangeTooEarly #29");
row("guardian veto rotation", "PASS", vetoed.hash,
  "separate guardian key vetoed the pending rotation");
row("admin execute vetoed rotation", "BLOCKED", afterVeto.hash,
  "AdminChangeNotFound #28, veto cannot be overridden by admin");
d.evidenceMatrix.total = rows.length;
d.evidenceMatrix.pass = rows.filter((r) => r.result === "PASS").length;
d.evidenceMatrix.blocked = rows.filter((r) => r.result === "BLOCKED").length;
fs.writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
console.log(`admin evidence recorded, matrix ${d.evidenceMatrix.total} rows`);
