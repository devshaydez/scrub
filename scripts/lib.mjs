// Shared helpers for Scrub deploy/demo/attack scripts (Stellar testnet).
// stellar-cli cannot reach RPC through this VM's proxy, so scripts use the
// Node SDK, which respects proxy env. On a normal machine either works.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

export const RPC_URL = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const PASSPHRASE = "Test SDF Network ; September 2015";
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const server = new StellarSdk.rpc.Server(RPC_URL);

export async function getDeployer() {
  if (process.env.STELLAR_SECRET) {
    return StellarSdk.Keypair.fromSecret(process.env.STELLAR_SECRET);
  }
  const keyFile = path.join(ROOT, ".keys", "deployer.json");
  if (fs.existsSync(keyFile)) {
    const { secret } = JSON.parse(fs.readFileSync(keyFile, "utf8"));
    return StellarSdk.Keypair.fromSecret(secret);
  }
  const kp = StellarSdk.Keypair.random();
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, JSON.stringify({ publicKey: kp.publicKey(), secret: kp.secret() }), { mode: 0o600 });
  console.log("generated testnet deployer", kp.publicKey(), "(secret saved to .keys/, gitignored, test only)");
  const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  const body = await res.json();
  if (!body.successful) throw new Error("friendbot failed: " + JSON.stringify(body).slice(0, 300));
  console.log("friendbot funded, tx", body.hash);
  return kp;
}

export function cpuOf(sim) {
  try {
    const built = sim.transactionData?.build ? sim.transactionData.build() : sim.transactionData;
    const res = typeof built?.resources === "function" ? built.resources() : built?.resources;
    const ins = typeof res?.instructions === "function" ? res.instructions() : res?.instructions;
    return ins != null ? Number(ins) : undefined;
  } catch {
    return undefined;
  }
}

// ---- admin multisig + guardian (testnet) ----
// Admin is a real Stellar multisig account: master key weight 1 plus a
// second signer weight 1, thresholds 2, so no single key can authorize
// an admin call. Guardian is a separate single-key account whose only
// contract power is vetoing pending loosening changes. Secrets live in
// .keys/ (gitignored, testnet only), generated on first deploy.
function loadOrCreateKey(file, extra) {
  const p = path.join(ROOT, ".keys", file);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  const rec = extra();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(rec), { mode: 0o600 });
  return rec;
}
export function adminKeys() {
  const rec = loadOrCreateKey("admin-multisig.json", () => {
    const account = StellarSdk.Keypair.random();
    const signer2 = StellarSdk.Keypair.random();
    return {
      account: account.publicKey(), accountSecret: account.secret(),
      signer2: signer2.publicKey(), signer2Secret: signer2.secret(),
      note: "testnet admin multisig 2-of-2, gitignored",
    };
  });
  return {
    account: StellarSdk.Keypair.fromSecret(rec.accountSecret),
    signer2: StellarSdk.Keypair.fromSecret(rec.signer2Secret),
    address: rec.account,
  };
}
export function guardianKey() {
  const rec = loadOrCreateKey("guardian.json", () => {
    const kp = StellarSdk.Keypair.random();
    return { publicKey: kp.publicKey(), secret: kp.secret(), note: "testnet guardian veto key, gitignored" };
  });
  return StellarSdk.Keypair.fromSecret(rec.secret);
}
async function friendbot(pub) {
  try { await server.getAccount(pub); return; } catch {}
  const res = await fetch(`https://friendbot.stellar.org/?addr=${pub}`);
  const body = await res.json();
  if (!body.successful) throw new Error("friendbot failed for " + pub);
  console.log("friendbot funded", pub, body.hash);
}
async function classicTx(source, signers, ops, label) {
  const account = await server.getAccount(source.publicKey());
  let b = new StellarSdk.TransactionBuilder(account, { fee: "100000", networkPassphrase: PASSPHRASE });
  for (const op of ops) b = b.addOperation(op);
  const tx = b.setTimeout(120).build();
  for (const kp of signers) tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label} send failed ${JSON.stringify(sent.errorResult)}`);
  let result = await server.getTransaction(sent.hash);
  while (result.status === "NOT_FOUND") {
    await new Promise((r) => setTimeout(r, 2000));
    result = await server.getTransaction(sent.hash);
  }
  if (result.status !== "SUCCESS") throw new Error(`${label} tx ${sent.hash} ${result.status}`);
  console.log(label, sent.hash);
  return sent.hash;
}
export function reserveKey() {
  const rec = loadOrCreateKey("reserve.json", () => {
    const kp = StellarSdk.Keypair.random();
    return { publicKey: kp.publicKey(), secret: kp.secret(), note: "testnet reserve account holding Circle USDC, gitignored" };
  });
  return StellarSdk.Keypair.fromSecret(rec.secret);
}

/// Externally issued reserve asset: Circle USDC on Stellar testnet
/// (issuer below, SAC CBIELTK6...), not a token Scrub mints. The reserve
/// account holds 20 USDC; the router prices it with the fresh USDC/USD
/// peg readings at route time and blocks unless it covers
/// max_total_amount x min_ratio (10 USDC cap x 150% = 15 USD required).
/// The funder buys any shortfall on the testnet SDEX with XLM.
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export async function ensureReserveToken(funder, reserveAccount, amount = "20.0000000") {
  await friendbot(reserveAccount.publicKey());
  await friendbot(funder.publicKey());
  const asset = new StellarSdk.Asset("USDC", USDC_ISSUER);
  const tokenId = asset.contractId(PASSPHRASE);
  const txs = {};
  const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
  const usdcBal = async (pub) => {
    const acct = await horizon.loadAccount(pub);
    const bal = acct.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER);
    return { acct, bal, have: Number(bal?.balance ?? 0) };
  };
  let reserve = await usdcBal(reserveAccount.publicKey());
  if (!reserve.bal) {
    txs.trustline = await classicTx(reserveAccount, [reserveAccount], [
      StellarSdk.Operation.changeTrust({ asset }),
    ], "reserve USDC trustline");
    reserve = await usdcBal(reserveAccount.publicKey());
  }
  const need = Number(amount) - reserve.have;
  if (need > 0) {
    let funderBal = await usdcBal(funder.publicKey());
    if (!funderBal.bal) {
      txs.funderTrustline = await classicTx(funder, [funder], [
        StellarSdk.Operation.changeTrust({ asset }),
      ], "funder USDC trustline");
      funderBal = await usdcBal(funder.publicKey());
    }
    if (funderBal.have < need) {
      const buy = (need - funderBal.have + 1).toFixed(7);
      txs.buy = await classicTx(funder, [funder], [
        StellarSdk.Operation.pathPaymentStrictReceive({
          sendAsset: StellarSdk.Asset.native(), sendMax: "5000",
          destination: funder.publicKey(), destAsset: asset, destAmount: buy, path: [],
        }),
      ], `SDEX XLM -> ${buy} USDC for reserve`);
    }
    txs.fund = await classicTx(funder, [funder], [
      StellarSdk.Operation.payment({
        destination: reserveAccount.publicKey(), asset, amount: need.toFixed(7),
      }),
    ], "fund reserve account Circle USDC");
  }
  const check = await simulate(tokenId, "balance", [scAddress(reserveAccount.publicKey())], funder.publicKey());
  if (check.error) throw new Error("reserve balance read failed: " + check.error);
  console.log("reserve token (Circle USDC)", tokenId, "account", reserveAccount.publicKey(), "balance", String(check.value));
  return {
    tokenId, account: reserveAccount.publicKey(), issuer: USDC_ISSUER,
    assetCode: "USDC", decimals: 7, balance: String(check.value), txs,
    note: "externally issued Circle USDC held in reserve account, priced by fresh USDC/USD peg readings in router; proves balance at route time, not ownership or that funds are unborrowed",
  };
}

export async function ensureAdminAccounts() {
  const { account, signer2, address } = adminKeys();
  const guardian = guardianKey();
  await friendbot(address);
  await friendbot(guardian.publicKey());
  const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
  const acct = await horizon.loadAccount(address);
  const hasSigner2 = acct.signers.some((s) => s.key === signer2.publicKey() && s.weight >= 1);
  const thresholdsOk = acct.thresholds.med_threshold >= 2 && acct.thresholds.high_threshold >= 2;
  if (!hasSigner2) {
    await classicTx(account, [account], [
      StellarSdk.Operation.setOptions({ signer: { ed25519PublicKey: signer2.publicKey(), weight: 1 } }),
    ], "admin multisig add signer2");
  }
  if (!thresholdsOk) {
    await classicTx(account, [account], [ // threshold still 1 here; extra signature would be tx_bad_auth_extra
      StellarSdk.Operation.setOptions({ lowThreshold: 2, medThreshold: 2, highThreshold: 2, masterWeight: 1 }),
    ], "admin multisig thresholds 2-of-2");
  }
  const after = await horizon.loadAccount(address);
  console.log("admin multisig", address, "signers", after.signers.map((s) => `${s.key.slice(0, 8)}:${s.weight}`).join(","),
    "thresholds", JSON.stringify(after.thresholds), "guardian", guardian.publicKey());
  return { admin: address, guardian: guardian.publicKey(), signers: after.signers, thresholds: after.thresholds };
}

export async function submitTx(keypair, operation, label, extraSigners = []) {
  const account = await server.getAccount(keypair.publicKey());
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`${label} simulation failed: ${sim.error}`);
  }
  tx = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  tx.sign(keypair);
  for (const kp of extraSigners) tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    throw new Error(`${label} send failed: ${JSON.stringify(sent.errorResult)}`);
  }
  let result = await server.getTransaction(sent.hash);
  while (result.status === "NOT_FOUND") {
    await new Promise((r) => setTimeout(r, 2000));
    result = await server.getTransaction(sent.hash);
  }
  if (result.status !== "SUCCESS") {
    throw new Error(`${label} tx ${sent.hash} status ${result.status}`);
  }
  console.log(`${label}: tx ${sent.hash}`);
  return { hash: sent.hash, result, sim };
}

export async function uploadWasm(keypair, wasmPath, label) {
  const wasm = fs.readFileSync(wasmPath);
  const op = StellarSdk.Operation.uploadContractWasm({ wasm });
  const { hash, result } = await submitTx(keypair, op, `upload ${label} (${wasm.length} bytes)`);
  const wasmHash = Buffer.from(StellarSdk.scValToNative(result.returnValue)).toString("hex");
  console.log(`  wasm hash ${wasmHash}`);
  return { wasmHash, txHash: hash };
}

export async function createContract(keypair, wasmHashHex, constructorArgs, label, saltHex) {
  const op = StellarSdk.Operation.createCustomContract({
    address: new StellarSdk.Address(keypair.publicKey()),
    wasmHash: Buffer.from(wasmHashHex, "hex"),
    salt: saltHex ? Buffer.from(saltHex, "hex") : undefined,
    constructorArgs,
  });
  const { hash, result } = await submitTx(keypair, op, `create ${label}`);
  const contractId = StellarSdk.Address.fromScVal(result.returnValue).toString();
  console.log(`  ${label} contract ${contractId}`);
  return { contractId, txHash: hash };
}

export async function invoke(keypair, contractId, fn, args, label, extraSigners = []) {
  const contract = new StellarSdk.Contract(contractId);
  const { hash, result, sim } = await submitTx(keypair, contract.call(fn, ...args), label || fn, extraSigners);
  return {
    hash,
    value: result.returnValue ? StellarSdk.scValToNative(result.returnValue) : null,
    cpu: cpuOf(sim),
  };
}

/// Admin call: source is the multisig account, envelope signed by both
/// keys, so require_auth(admin) is satisfied 2-of-2.
export async function invokeAdmin(contractId, fn, args, label) {
  const { account, signer2 } = adminKeys();
  return invoke(account, contractId, fn, args, label || fn, [signer2]);
}
export async function invokeGuardian(contractId, fn, args, label) {
  return invoke(guardianKey(), contractId, fn, args, label || fn);
}

export async function simulate(contractId, fn, args, sourcePublicKey) {
  const account = await server.getAccount(sourcePublicKey);
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) return { error: sim.error, cpu: cpuOf(sim) };
  return {
    value: sim.result?.retval ? StellarSdk.scValToNative(sim.result.retval) : null,
    cpu: cpuOf(sim),
  };
}

// ---- ScVal helpers ----
export const scAddress = (a) => new StellarSdk.Address(a).toScVal();
export const scBytes = (buf) => StellarSdk.xdr.ScVal.scvBytes(buf);
export const scU32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });
export const scU64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
export const scI128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
export const scBool = (b) => StellarSdk.xdr.ScVal.scvBool(b);
export const scSymbol = (s) => StellarSdk.xdr.ScVal.scvSymbol(s);
export const scVec = (items) => StellarSdk.xdr.ScVal.scvVec(items);
export const scOption = (v) => (v == null ? StellarSdk.xdr.ScVal.scvVoid() : v);
// Soroban contracttype struct = ScMap with symbol keys sorted by key.
export function scStruct(fields) {
  const entries = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(
      ([k, v]) =>
        new StellarSdk.xdr.ScMapEntry({ key: scSymbol(k), val: v })
    );
  return StellarSdk.xdr.ScVal.scvMap(entries);
}

// ---- Groth16 VK conversion (snarkjs JSON -> Soroban byte encodings) ----
function fieldTo32(dec) {
  const hex = BigInt(dec).toString(16).padStart(64, "0");
  return Buffer.from(hex, "hex");
}
export function g1ToBytes(point) {
  // snarkjs [x, y, 1]
  return Buffer.concat([fieldTo32(point[0]), fieldTo32(point[1])]);
}
export function g2ToBytes(point) {
  // snarkjs [[x_c0, x_c1], [y_c0, y_c1], [1,0]]; Soroban/Ethereum encoding
  // is x_c1||x_c0||y_c1||y_c0, so swap each pair.
  return Buffer.concat([
    fieldTo32(point[0][1]),
    fieldTo32(point[0][0]),
    fieldTo32(point[1][1]),
    fieldTo32(point[1][0]),
  ]);
}
export function vkToScVal(vk) {
  return scStruct({
    alpha: scBytes(g1ToBytes(vk.vk_alpha_1)),
    beta: scBytes(g2ToBytes(vk.vk_beta_2)),
    gamma: scBytes(g2ToBytes(vk.vk_gamma_2)),
    delta: scBytes(g2ToBytes(vk.vk_delta_2)),
    ic: scVec(vk.IC.map((p) => scBytes(g1ToBytes(p)))),
  });
}
export function proofToScVal(proof) {
  return scStruct({
    a: scBytes(g1ToBytes(proof.pi_a)),
    b: scBytes(g2ToBytes(proof.pi_b)),
    c: scBytes(g1ToBytes(proof.pi_c)),
  });
}

// Submit a transaction expected to fail on-chain, so the failure itself is
// recorded with a tx hash. Simulation error still carries the footprint;
// assemble with it, sign, send, and report the recorded status.
export async function simulateRaw(keypair, contractId, fn, args) {
  const account = await server.getAccount(keypair.publicKey());
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "10000000", networkPassphrase: PASSPHRASE,
  }).addOperation(contract.call(fn, ...args)).setTimeout(60).build();
  return server.simulateTransaction(tx);
}

export async function invokeExpectFail(keypair, contractId, fn, args, label, footprintSim = null, extraSigners = []) {
  const account = await server.getAccount(keypair.publicKey());
  const contract = new StellarSdk.Contract(contractId);
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  const simError = StellarSdk.rpc.Api.isSimulationError(sim) ? sim.error : null;
  // assembleTransaction rejects error simulations; build manually with the
  // simulation footprint so the failing tx is recorded on-chain.
  const account2 = await server.getAccount(keypair.publicKey());
  tx = new StellarSdk.TransactionBuilder(account2, {
    fee: String(1_000_000 + Number((footprintSim ?? sim).minResourceFee ?? 0)),
    networkPassphrase: PASSPHRASE,
    sorobanData: (footprintSim ?? sim).transactionData.build(),
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(120)
    .build();
  tx.sign(keypair);
  for (const kp of extraSigners) tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    return { hash: sent.hash ?? null, status: "SEND_ERROR", simError, errorResult: JSON.stringify(sent.errorResult ?? null) };
  }
  let result = await server.getTransaction(sent.hash);
  while (result.status === "NOT_FOUND") {
    await new Promise((r) => setTimeout(r, 2000));
    result = await server.getTransaction(sent.hash);
  }
  console.log(`${label}: tx ${sent.hash} status ${result.status} simError ${simError}`);
  return { hash: sent.hash, status: result.status, simError };
}

// Build Vec<AttestorSig> ScVal from [{id, publicKeyHex, signature}].
export function signersScVal(entries) {
  return scVec(entries.map((e) => scStruct({
    attestor_id: scU32(e.id),
    public_key: scBytes(Buffer.from(e.publicKeyHex, "hex")),
    signature: scBytes(Buffer.from(e.signature)),
  })));
}

export async function invokeAdminExpectFail(contractId, fn, args, label, footprintSim = null) {
  const { account, signer2 } = adminKeys();
  return invokeExpectFail(account, contractId, fn, args, label, footprintSim, [signer2]);
}
