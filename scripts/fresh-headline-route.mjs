// Fresh headline route: attest (new epoch) -> CCTP burn (new nonce) ->
// Circle forwarding mint into headline vault -> creditRoute -> supplyToAave.
// One route ID across burn/mint/credit/supply. Resumable: each step is
// recorded in deployments.json under headlineRoute as soon as it lands.
// Usage: node scripts/fresh-headline-route.mjs [--preflight]
import fs from "fs";
import path from "path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ethers } from "ethers";
import {
  ROOT, getDeployer, invoke, simulate,
  scAddress, scBytes, scU32, scU64, scI128, scStruct, scVec, proofToScVal, signersScVal,
} from "./lib.mjs";
import {
  generateReservesProof, computeReservesCommitment, computePositionCommitment,
} from "../circuits/lib/scrub-zk.mjs";

const deploymentsPath = path.join(ROOT, "deployments.json");
const d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));
const C = d.contracts;
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const REFLECTOR = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
// Epochs must strictly increase on-chain (EpochReplay #24), so the
// headline attestation uses last_epoch + 1 read from the router.
let EPOCH = null;
const AMOUNT_STROOPS = 10_000_000; // 1 USDC
const deployer = await getDeployer();
const save = () => fs.writeFileSync(deploymentsPath, JSON.stringify(d, null, 2) + "\n");
const cliKey = (role) => JSON.parse(fs.readFileSync(path.join(ROOT, "cli/keys", `${role}.json`), "utf8"));

async function stellarTxMeta(hash) {
  const { server } = await import("./lib.mjs");
  const tx = await server.getTransaction(hash);
  return { ledger: tx.ledger, createdAtUtc: tx.createdAt ? new Date(tx.createdAt * 1000).toISOString() : null, status: tx.status };
}
async function evmTxMeta(provider, hash) {
  const [tx, receipt] = await Promise.all([provider.getTransaction(hash), provider.getTransactionReceipt(hash)]);
  const block = await provider.getBlock(receipt.blockNumber);
  return { from: tx.from, to: tx.to, block: receipt.blockNumber,
    timestampUtc: new Date(Number(block.timestamp) * 1000).toISOString(),
    gasUsed: receipt.gasUsed.toString(), gasPriceWei: (receipt.gasPrice ?? tx.gasPrice)?.toString() ?? null,
    feeWei: receipt.fee?.toString() ?? null, status: receipt.status };
}
const provider = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const evmKey = JSON.parse(fs.readFileSync(path.join(ROOT, ".keys", "evm.json"), "utf8")).privateKey;
const wallet = new ethers.Wallet(evmKey, provider);
const vaultAddr = d.evmVaultV2;
const vault = new ethers.Contract(vaultAddr, [
  "function creditRoute(bytes32 routeId,uint256 amount,bytes32 commitment)",
  "function supplyToAave(uint256 amount)",
  "function totalAssets() view returns (uint256)",
  "function totalShares() view returns (uint256)",
  "function accountedAssets() view returns (uint256)",
  "function aavePrincipal() view returns (uint256)",
  "function liquidBalance() view returns (uint256)",
  "function aTokenBalance() view returns (uint256)",
  "function unsyncedYield() view returns (uint256)",
  "function creditedRoutes(bytes32) view returns (bool)",
  "function positions(bytes32) view returns (uint256 principal,uint256 shares,bool active)",
], wallet);
const usdcEvm = new ethers.Contract(d.yield.asset, [
  "function balanceOf(address) view returns (uint256)",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
], provider);
const pool = new ethers.Contract(d.yield.pool, [
  "function getReserveData(address) view returns (tuple(uint256 configuration,uint128 liquidityIndex,uint128 currentLiquidityRate,uint128 variableBorrowIndex,uint128 currentVariableBorrowRate,uint128 currentStableBorrowRate,uint40 lastUpdateTimestamp,uint16 id,address aTokenAddress,address stableDebtTokenAddress,address variableDebtTokenAddress,address interestRateStrategyAddress,uint128 accruedToTreasury,uint128 unbacked,uint128 isolationModeTotalDebt))",
], provider);

async function vaultState() {
  const [block, totalAssets, totalShares, accountedAssets, aavePrincipal, liquid, aToken, unsynced] =
    await Promise.all([
      provider.getBlockNumber(), vault.totalAssets(), vault.totalShares(),
      vault.accountedAssets(), vault.aavePrincipal(), vault.liquidBalance(),
      vault.aTokenBalance(), vault.unsyncedYield(),
    ]);
  const reserve = await pool.getReserveData(d.yield.asset);
  return {
    readAtUtc: new Date().toISOString(), block,
    totalAssets: totalAssets.toString(), totalShares: totalShares.toString(),
    accountedAssets: accountedAssets.toString(), aavePrincipal: aavePrincipal.toString(),
    liquidUsdc: liquid.toString(), aTokenBalance: aToken.toString(),
    unsyncedYield: unsynced.toString(),
    backing: (liquid + aToken).toString(),
    liquidityIndex: (Number(reserve.liquidityIndex) / 1e27).toFixed(10),
    supplyAprPct: (Number(reserve.currentLiquidityRate) / 1e25).toFixed(4),
  };
}

async function fetchValuation() {
  const StellarSdk = await import("@stellar/stellar-sdk");
  const asset = StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"), StellarSdk.xdr.ScVal.scvSymbol("BTC"),
  ]);
  const sim = await simulate(REFLECTOR, "lastprice", [asset], deployer.publicKey());
  if (sim.error || !sim.value) throw new Error("Reflector BTC read failed: " + sim.error);
  return BigInt(sim.value.price) / 10_000_000n;
}

async function preflight() {
  const bal = await simulate(USDC_SAC, "balance", [scAddress(C.router)], deployer.publicKey());
  const paused = await simulate(C.router, "paused", [], deployer.publicKey());
  const nonces = {};
  for (let n = 0; n <= 20; n++) {
    const r = await simulate(C.router, "nonce_used", [scU64(n)], deployer.publicKey());
    nonces[n] = r.value;
  }
  const valuation = await fetchValuation();
  const quorum = await simulate(C.quorum, "read_quorum", [scI128(valuation)], deployer.publicKey());
  const quorumJson = JSON.parse(JSON.stringify(quorum.value ?? null, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  const eth = await provider.getBalance(wallet.address);
  const state = await vaultState();
  console.log(JSON.stringify({
    router: C.router, routerUsdcStroops: String(bal.value), paused: paused.value,
    nonces, valuationBtcUsd1e7: valuation.toString(),
    quorum: JSON.stringify(quorum, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    evmDeployer: wallet.address, evmEth: ethers.formatEther(eth),
    vault: vaultAddr, vaultState: state,
  }, null, 2));
  return { routerUsdc: BigInt(bal.value), nonces, valuation, state, quorum: quorumJson, quorumStatus: Array.isArray(quorumJson) ? quorumJson[1] : null };
}

function reportMessage(epoch, valuation, commitmentBuf, attestorId) {
  const e = Buffer.alloc(8); e.writeBigUInt64BE(BigInt(epoch));
  const v = Buffer.alloc(16);
  v.writeBigInt64BE(BigInt(valuation) >> 64n, 0);
  v.writeBigUInt64BE(BigInt(valuation) & ((1n << 64n) - 1n), 8);
  const a = Buffer.alloc(4); a.writeUInt32BE(attestorId);
  const r = Buffer.alloc(4); r.writeUInt32BE(15000);
  return Buffer.concat([Buffer.from("ROUTER:REPORT:V1"), e, v, commitmentBuf, a, r]);
}
function routeMessage(amount, destDomain, vaultBuf, nonce, expiry, attestationIdBuf) {
  const amt = Buffer.alloc(16);
  amt.writeBigInt64BE(BigInt(amount) >> 64n, 0);
  amt.writeBigUInt64BE(BigInt(amount) & ((1n << 64n) - 1n), 8);
  const dd = Buffer.alloc(4); dd.writeUInt32BE(destDomain);
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(nonce));
  const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(expiry));
  const rail = Buffer.alloc(4); rail.writeUInt32BE(0);
  return Buffer.concat([Buffer.from("ROUTER:ROUTE:V1"), amt, dd, vaultBuf, n, x, attestationIdBuf, rail]);
}

function reportFor(epoch) {
  return {
    balances: ["500000", "400000", "300000", "200000", "100000", "50000", "25000", "25000"],
    liabilities: "1000000", salt: "12345678901234567890",
    epoch: String(epoch), min_ratio_bps: "15000",
  };
}

async function attest(valuation) {
  const REPORT = reportFor(EPOCH);
  const commitmentDec = await computeReservesCommitment(REPORT);
  const commitmentBuf = Buffer.from(BigInt(commitmentDec).toString(16).padStart(64, "0"), "hex");
  const { proof, publicSignals } = await generateReservesProof(REPORT);
  const signers = [1, 2].map((id) => {
    const key = cliKey(id === 1 ? "attestor" : `attestor${id}`);
    const msg = reportMessage(EPOCH, valuation, commitmentBuf, id);
    const signature = ml_dsa65.sign(msg, Buffer.from(key.secretKey, "hex"));
    if (!ml_dsa65.verify(signature, msg, Buffer.from(key.publicKey, "hex"))) throw new Error("local verify failed");
    return { id, publicKeyHex: key.publicKey, signature };
  });
  const report = scStruct({
    epoch: scU64(EPOCH), valuation_price: scI128(valuation),
    commitment: scBytes(commitmentBuf), min_ratio_bps: scU32(15000),
  });
  const signals = scVec(publicSignals.map((s) => scBytes(Buffer.from(BigInt(s).toString(16).padStart(64, "0"), "hex"))));
  const sim = await simulate(C.router, "submit_attestation",
    [signersScVal(signers), report, proofToScVal(proof), signals], deployer.publicKey());
  if (sim.error) throw new Error("attest simulation failed: " + sim.error);
  const r = await invoke(deployer, C.router, "submit_attestation",
    [signersScVal(signers), report, proofToScVal(proof), signals],
    `headline submit_attestation epoch ${EPOCH} (2-of-3 + ZK)`);
  return { tx: r.hash, cpu: r.cpu, attestationId: Buffer.from(r.value).toString("hex"),
           commitment: commitmentBuf.toString("hex"), valuationBtcUsd1e7: valuation.toString() };
}

async function burn(attestationId, nonce) {
  const vault32 = Buffer.concat([Buffer.alloc(12), Buffer.from(vaultAddr.slice(2), "hex")]);
  const attestationIdBuf = Buffer.from(attestationId, "hex");
  const expiry = Math.floor(Date.now() / 1000) + 1800;
  const treasurer = cliKey("treasurer");
  const msg = routeMessage(AMOUNT_STROOPS, 6, vault32, nonce, expiry, attestationIdBuf);
  const sig = ml_dsa65.sign(msg, Buffer.from(treasurer.secretKey, "hex"));
  const req = scStruct({
    amount: scI128(AMOUNT_STROOPS), dest_domain: scU32(6), vault: scBytes(vault32),
    nonce: scU64(nonce), expiry: scU64(expiry), rail: scU32(0),
  });
  const sim = await simulate(C.router, "route", [scBytes(attestationIdBuf), req, scBytes(Buffer.from(sig))], deployer.publicKey());
  if (sim.error) throw new Error("route simulation failed: " + sim.error);
  const r = await invoke(deployer, C.router, "route",
    [scBytes(attestationIdBuf), req, scBytes(Buffer.from(sig))],
    `headline route CCTP burn 1 USDC nonce ${nonce}`);
  return { tx: r.hash, cpu: r.cpu, routeId: Buffer.from(r.value).toString("hex"), nonce, expiry };
}

async function waitMint(burnTx, liquidBefore, fromBlock) {
  const url = `https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${burnTx}`;
  for (let i = 0; i < 60; i++) {
    const j = await (await fetch(url)).json().catch(() => ({}));
    const m = j.messages?.[0];
    const liquid = await vault.liquidBalance();
    console.log(new Date().toISOString(), "iris", m?.status ?? "none", "vaultLiquid", liquid.toString());
    if (liquid > liquidBefore) {
      const minted = liquid - liquidBefore;
      // Find the mint Transfer log into the vault.
      const logs = await usdcEvm.queryFilter(usdcEvm.filters.Transfer(null, vaultAddr), fromBlock, "latest");
      const hit = logs.filter((l) => l.args.value === minted).pop();
      return { mintedUsdc6dec: minted.toString(), mintTx: hit?.transactionHash ?? null,
               mintBlock: hit?.blockNumber ?? null, irisStatus: m?.status ?? null,
               eventNonce: m?.eventNonce ?? null };
    }
    await new Promise((r) => setTimeout(r, 15000));
  }
  throw new Error("mint not landed within 15 minutes");
}

const pre = await preflight();
if (process.argv.includes("--preflight")) process.exit(0);
if (pre.routerUsdc < BigInt(AMOUNT_STROOPS)) throw new Error(`router USDC ${pre.routerUsdc} stroops < 1 USDC, fund first`);

d.headlineRoute ??= {};
const H = d.headlineRoute;
if (H.epoch) EPOCH = H.epoch;
else {
  const r = await simulate(C.router, "last_epoch", [], deployer.publicKey());
  if (r.error) throw new Error("last_epoch read failed: " + r.error);
  EPOCH = Number(r.value) + 1;
}
console.log("headline epoch", EPOCH);
H.note = `Fresh headline route ${new Date().toISOString().slice(0,10)} on the fresh deployment: epoch ${EPOCH} attestation, nonce 1, burn/mint/credit/supply/Axelar/LayerZero share one route ID credited in the fresh vault.`;
H.oraclePricesAtAttest = { readAtUtc: new Date().toISOString(), valuationBtcUsd1e7: pre.valuation.toString(), quorum: pre.quorum };
H.vault = vaultAddr;
H.amountBurnedUsdc = "1";
H.stateBefore ??= pre.state;
save();

if (!H.attestTx) {
  const a = await attest(pre.valuation);
  Object.assign(H, { attestTx: a.tx, attestCpu: a.cpu, attestationId: a.attestationId,
                     epoch: EPOCH, reportCommitment: a.commitment, valuationBtcUsd1e7: a.valuationBtcUsd1e7,
                     attestMeta: await stellarTxMeta(a.tx) });
  d.attestationId = a.attestationId; d.txs.attest = a.tx;
  save(); console.log("attest recorded", a);
}
if (!H.burnTx) {
  const nonce = Object.entries(pre.nonces).find(([n, used]) => Number(n) >= 1 && !used)?.[0];
  if (nonce === undefined) throw new Error("no unused nonce >= 1 in scanned range");
  H.evmBlockBeforeBurn = await provider.getBlockNumber();
  H.liquidBeforeMint = (await vault.liquidBalance()).toString();
  save();
  const b = await burn(H.attestationId, Number(nonce));
  Object.assign(H, { burnTx: b.tx, burnCpu: b.cpu, routeId: b.routeId, nonce: b.nonce, burnMeta: await stellarTxMeta(b.tx) });
  d.routeId = b.routeId; d.nextNonce = b.nonce + 1; d.txs.cctpBurn = b.tx; d.txs.route = b.tx;
  save(); console.log("burn recorded", b);
}
if (!H.mintTx) {
  const m = await waitMint(H.burnTx, BigInt(H.liquidBeforeMint), H.evmBlockBeforeBurn);
  Object.assign(H, m);
  if (m.mintTx) {
    H.mintMeta = await evmTxMeta(provider, m.mintTx);
    H.mintGasPayer = H.mintMeta.from;
    H.cctpFeeUsdc6dec = (BigInt(AMOUNT_STROOPS) / 10n - BigInt(m.mintedUsdc6dec)).toString();
    d.txs.cctpMint = m.mintTx; d.txs.cctpMintBaseSepolia = m.mintTx;
    d.cctpMintedUsdc6dec = m.mintedUsdc6dec;
  }
  save(); console.log("mint recorded", m);
}
const routeId32 = "0x" + H.routeId;
const minted = BigInt(H.mintedUsdc6dec);
if (!H.creditTx) {
  if (await vault.creditedRoutes(routeId32)) throw new Error("route already credited, refusing");
  const secret = BigInt("0x" + H.routeId.slice(0, 15)).toString();
  const salt = BigInt("0x" + H.routeId.slice(16, 31)).toString();
  const commitmentDec = await computePositionCommitment({ secret, amount: minted.toString(), salt });
  const commitment = ethers.zeroPadValue(ethers.toBeHex(BigInt(commitmentDec)), 32);
  const tx = await vault.creditRoute(routeId32, minted, commitment);
  const receipt = await tx.wait();
  H.creditTx = tx.hash; H.creditBlock = receipt.blockNumber; H.positionCommitment = commitment;
  H.creditMeta = await evmTxMeta(provider, tx.hash);
  const pos = await vault.positions(commitment);
  H.position = { principal: pos.principal.toString(), shares: pos.shares.toString(), active: pos.active };
  H.stateAfterCredit = await vaultState();
  save(); console.log("credit recorded", tx.hash, H.position, H.stateAfterCredit);
}
if (!H.supplyTx) {
  const tx = await vault.supplyToAave(minted);
  const receipt = await tx.wait();
  H.supplyTx = tx.hash; H.supplyBlock = receipt.blockNumber;
  H.supplyMeta = await evmTxMeta(provider, tx.hash);
  d.yield = { ...d.yield, supplyTx: tx.hash, suppliedUsdc6dec: minted.toString() };
  H.stateAfterSupply = await vaultState();
  save(); console.log("supply recorded", tx.hash, H.stateAfterSupply);
}
if (H.attestMeta?.createdAtUtc && H.supplyMeta?.timestampUtc) {
  H.timing = {
    attestUtc: H.attestMeta.createdAtUtc,
    burnUtc: H.burnMeta?.createdAtUtc ?? null,
    mintUtc: H.mintMeta?.timestampUtc ?? null,
    creditUtc: H.creditMeta?.timestampUtc ?? null,
    supplyUtc: H.supplyMeta.timestampUtc,
    attestToSupplySeconds: Math.round((Date.parse(H.supplyMeta.timestampUtc) - Date.parse(H.attestMeta.createdAtUtc)) / 1000),
  };
}
H.creditedRoutesRouteId = await vault.creditedRoutes(routeId32);
H.stateFinal = await vaultState();
save();
console.log("HEADLINE ROUTE COMPLETE", JSON.stringify(H, null, 2));
