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

export async function submitTx(keypair, operation, label) {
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

export async function invoke(keypair, contractId, fn, args, label) {
  const contract = new StellarSdk.Contract(contractId);
  const { hash, result, sim } = await submitTx(keypair, contract.call(fn, ...args), label || fn);
  return {
    hash,
    value: result.returnValue ? StellarSdk.scValToNative(result.returnValue) : null,
    cpu: cpuOf(sim),
  };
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

export async function invokeExpectFail(keypair, contractId, fn, args, label, footprintSim = null) {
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
