// V2 signed-message layouts, shared by every Scrub script and the hosted
// demo. Every authorization binds the Stellar network (network_id =
// SHA-256 of the network passphrase) and the exact router contract, so a
// signature for one network or router can never verify on another.
// Layouts mirror contracts/common/src/lib.rs exactly.
import { createHash } from "crypto";

export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const networkId = (passphrase = TESTNET_PASSPHRASE) =>
  createHash("sha256").update(passphrase).digest();

export const i128be = (v) => {
  const b = Buffer.alloc(16);
  b.writeBigInt64BE(BigInt(v) >> 64n, 0);
  b.writeBigUInt64BE(BigInt(v) & ((1n << 64n) - 1n), 8);
  return b;
};
export const u64be = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(v)); return b; };
export const u32be = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(Number(v)); return b; };

const bound = (domain, router) =>
  Buffer.concat([Buffer.from(domain), networkId(), Buffer.from(router)]);

export function reportMessage(router, epoch, valuation, commitmentBuf, attestorId, ratioBps, maxTotalAmount) {
  return Buffer.concat([
    bound("SCRUB:REPORT:V2", router), u64be(epoch), i128be(valuation),
    commitmentBuf, u32be(attestorId), u32be(ratioBps), i128be(maxTotalAmount),
  ]);
}
export function routeMessage(router, amount, destDomain, vaultBuf, nonce, expiry, attestationIdBuf, rail = 0) {
  return Buffer.concat([
    bound("SCRUB:ROUTE:V2", router), i128be(amount), u32be(destDomain), vaultBuf,
    u64be(nonce), u64be(expiry), attestationIdBuf, u32be(rail),
  ]);
}
export function recoveryMessage(router, proposalId, recipient, amount, executeAfter) {
  return Buffer.concat([
    bound("SCRUB:RECOVERY:V2", router), u64be(proposalId), Buffer.from(recipient),
    i128be(amount), u64be(executeAfter),
  ]);
}
export function treasurerPossessionMessage(router, publicKeyBuf) {
  return Buffer.concat([bound("SCRUB:TREASURER:REGISTER:V2", router), publicKeyBuf]);
}

// Reserves report inputs used by the evidence scripts. Balances and
// liabilities are in USDC stroops (7 decimals): 320 USDC of stated
// reserves against 200 USDC of liabilities (160% coverage), and the
// attestation total cap is proved no greater than liabilities.
export const REPORT_BASE = {
  balances: ["1000000000", "800000000", "600000000", "400000000",
             "200000000", "100000000", "50000000", "50000000"],
  liabilities: "2000000000",
  salt: "12345678901234567890",
};
export const DEFAULT_MAX_TOTAL_AMOUNT = "100000000"; // 10 USDC per attestation
