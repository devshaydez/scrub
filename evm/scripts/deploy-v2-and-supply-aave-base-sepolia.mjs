// Deploy ScrubVaultV2 (real Aave yield) on Base Sepolia, migrate the
// credited CCTP position from ScrubVault v1, and supply USDC to Aave.
//
// Why: v1 yield was simulated (operator-funded). V2 supplies idle USDC
// to the Aave v3 legacy market on Base Sepolia that lists Circle USDC
// (Pool 0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b). Aave's current
// official Base Sepolia market lists a faucet test token instead of
// Circle USDC, so CCTP-minted USDC cannot earn there; the legacy market
// accepts the exact CCTP token and pays real (testnet) interest via
// aBasSepUSDC. Verified live by this script before any funds move:
// reserve asset == Circle USDC, active, not frozen/paused, supply rate.
//
// Migration path (v1 has no owner transfer-out; position shares are
// vault-held): a real Groth16 position proof withdraws the position
// from v1 with the recipient bound to the new v2 vault, so the 4.94
// USDC lands directly in v2. The relayer then credits the SAME routeId
// and commitment in v2. The v1 position is closed by that withdrawal
// (nullifier consumed in v1); the position lives on in v2. This is
// recorded honestly in deployments.json ("yield" / "migration").
//
// Then supplyToAave(4.00 USDC), keeping 0.94 USDC liquid in v2.
//
// Keys: DEPLOYER_PRIVATE_KEY env, or .keys/evm.json (gitignored,
// testnet only). Never commit a key. Position secret/salt default to
// the public test values already in this repo (test position only).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { compileAll } from "./compile.mjs";
import { generatePositionProof } from "../../circuits/lib/scrub-zk.mjs";

const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const AAVE_LEGACY_POOL = "0x07eA79F68B2B3df564D0A34F8e19D9B1e339814b";
const BASE_SEPOLIA_CHAIN_ID = 84532n;
const SUPPLY_AMOUNT = 4_000_000n; // 4.00 of the 4.94 USDC; 0.94 stays liquid
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const ERC20 = [
  "function balanceOf(address) view returns (uint256)",
  "function symbol() view returns (string)",
];
const POOL = [
  "function getReserveData(address) view returns (tuple(uint256 configuration,uint128 liquidityIndex,uint128 currentLiquidityRate,uint128 variableBorrowIndex,uint128 currentVariableBorrowRate,uint128 currentStableBorrowRate,uint40 lastUpdateTimestamp,uint16 id,address aTokenAddress,address stableDebtTokenAddress,address variableDebtTokenAddress,address interestRateStrategyAddress,uint128 accruedToTreasury,uint128 unbacked,uint128 isolationModeTotalDebt))",
  "function getReservesList() view returns (address[])",
];

function fail(msg) {
  console.error(`Refusing: ${msg}`);
  process.exit(1);
}

async function main() {
  const deploymentsPath = join(root, "deployments.json");
  const deployments = JSON.parse(readFileSync(deploymentsPath, "utf8"));
  const v1Address = deployments.destinationVaultDeploy.vault;
  const verifierAddress = deployments.destinationVaultDeploy.positionVerifier;
  const routeId = "0x" + deployments.routeId;
  const amount = BigInt(deployments.cctpMintedUsdc6dec);

  const provider = new ethers.JsonRpcProvider(
    process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org",
  );
  const network = await provider.getNetwork();
  if (network.chainId !== BASE_SEPOLIA_CHAIN_ID) {
    fail(`RPC chainId ${network.chainId}, expected Base Sepolia ${BASE_SEPOLIA_CHAIN_ID}`);
  }

  const privateKey =
    process.env.DEPLOYER_PRIVATE_KEY ??
    JSON.parse(readFileSync(join(root, ".keys", "evm.json"), "utf8")).privateKey;
  const deployer = new ethers.Wallet(privateKey, provider);
  const eth = await provider.getBalance(deployer.address);
  console.log(`Deployer: ${deployer.address} balance ${ethers.formatEther(eth)} ETH`);
  if (eth === 0n) fail("deployer has 0 Base Sepolia ETH");

  const usdc = new ethers.Contract(BASE_SEPOLIA_USDC, ERC20, provider);
  const pool = new ethers.Contract(AAVE_LEGACY_POOL, POOL, provider);

  // ---- Pre-flight: Aave legacy reserve is the exact Circle USDC ----
  const reserves = await pool.getReservesList();
  if (!reserves.some((a) => a.toLowerCase() === BASE_SEPOLIA_USDC.toLowerCase())) {
    fail(`Circle USDC not in legacy pool reserves list: ${reserves}`);
  }
  const reserve = await pool.getReserveData(BASE_SEPOLIA_USDC);
  const cfg = reserve.configuration;
  const bit = (n) => ((cfg >> BigInt(n)) & 1n) === 1n;
  const [active, frozen, paused] = [bit(56), bit(57), bit(60)];
  const supplyAprPct = Number(reserve.currentLiquidityRate) / 1e25;
  console.log(
    `Aave legacy USDC reserve: aToken ${reserve.aTokenAddress} active=${active} ` +
      `frozen=${frozen} paused=${paused} supplyAPR=${supplyAprPct.toFixed(4)}%`,
  );
  if (!active || frozen || paused) fail("USDC reserve not supplyable (active/frozen/paused)");
  const aToken = new ethers.Contract(
    reserve.aTokenAddress,
    [...ERC20, "function UNDERLYING_ASSET_ADDRESS() view returns (address)", "function totalSupply() view returns (uint256)"],
    provider,
  );
  const underlying = await aToken.UNDERLYING_ASSET_ADDRESS();
  if (underlying.toLowerCase() !== BASE_SEPOLIA_USDC.toLowerCase()) {
    fail(`aToken underlying ${underlying} != Circle USDC`);
  }
  const aTokenLiquidity = await usdc.balanceOf(reserve.aTokenAddress);
  console.log(
    `aToken ${await aToken.symbol()} underlying OK, totalSupply ${await aToken.totalSupply()}, ` +
      `liquid USDC in reserve ${aTokenLiquidity}`,
  );

  // ---- Pre-flight: v1 position state ----
  const artifacts = compileAll();
  const v1 = new ethers.Contract(v1Address, artifacts.ScrubVault.abi, deployer);
  const secret = process.env.POSITION_SECRET ?? "424242424242424242424242";
  const salt = process.env.POSITION_SALT ?? "98765432109876543210";
  // Commitment is recipient-independent; derive it via a throwaway proof
  // input check against the recorded commitment instead: read position
  // for the recorded commitment from evm/deployment-base-sepolia.json.
  const evmDeployment = JSON.parse(
    readFileSync(join(root, "evm", "deployment-base-sepolia.json"), "utf8"),
  );
  const commitment32 = evmDeployment.commitment;
  const position = await v1.positions(commitment32);
  const v1Usdc = await usdc.balanceOf(v1Address);
  console.log(
    `v1 ${v1Address}: position principal=${position.principal} shares=${position.shares} ` +
      `active=${position.active} vaultUSDC=${v1Usdc} totalAssets=${await v1.totalAssets()}`,
  );
  if (!position.active || position.principal !== amount) fail("v1 position not active at expected amount");
  if (v1Usdc < amount) fail("v1 USDC balance below position amount");

  // ---- Deploy v2 ----
  const v2Artifact = artifacts.ScrubVaultV2;
  const v2 = await new ethers.ContractFactory(v2Artifact.abi, v2Artifact.bytecode, deployer).deploy(
    BASE_SEPOLIA_USDC, deployer.address, verifierAddress, AAVE_LEGACY_POOL,
  );
  const deployTx = v2.deploymentTransaction();
  await v2.waitForDeployment();
  const v2Address = await v2.getAddress();
  console.log(`ScrubVaultV2: ${v2Address} tx ${deployTx.hash} status ${(await provider.getTransactionReceipt(deployTx.hash)).status}`);
  console.log(`v2 aToken (from pool reserve data): ${await v2.aToken()}`);
  if ((await v2.aToken()).toLowerCase() !== reserve.aTokenAddress.toLowerCase()) {
    fail("v2 aToken does not match pool reserve aToken");
  }

  // ---- Migrate: real proof withdrawal v1 -> v2 ----
  const { proof, publicSignals, commitment } = await generatePositionProof({
    secret,
    salt,
    amount: amount.toString(),
    recipient: BigInt(v2Address).toString(),
  });
  const proofCommitment32 = ethers.zeroPadValue(ethers.toBeHex(BigInt(commitment)), 32);
  if (proofCommitment32.toLowerCase() !== commitment32.toLowerCase()) {
    fail(`proof commitment ${proofCommitment32} != recorded ${commitment32} (wrong secret/salt)`);
  }
  const a = [BigInt(proof.pi_a[0]), BigInt(proof.pi_a[1])];
  const b = [
    [BigInt(proof.pi_b[0][1]), BigInt(proof.pi_b[0][0])],
    [BigInt(proof.pi_b[1][1]), BigInt(proof.pi_b[1][0])],
  ];
  const c = [BigInt(proof.pi_c[0]), BigInt(proof.pi_c[1])];
  const signals = publicSignals.map(BigInt);
  const payout = await v1.withdrawWithProof.staticCall(a, b, c, signals, v2Address);
  console.log(`withdrawWithProof staticCall OK, payout ${payout}`);
  const withdrawTx = await v1.withdrawWithProof(a, b, c, signals, v2Address);
  console.log(`v1 withdrawWithProof -> v2: tx ${withdrawTx.hash} status ${(await withdrawTx.wait()).status}`);
  const v2UsdcAfterMigrate = await usdc.balanceOf(v2Address);
  const v1PositionAfter = await v1.positions(commitment32);
  console.log(
    `after migrate: v2 USDC=${v2UsdcAfterMigrate} v1 USDC=${await usdc.balanceOf(v1Address)} ` +
      `v1 position active=${v1PositionAfter.active} v1 totalAssets=${await v1.totalAssets()}`,
  );
  if (v2UsdcAfterMigrate !== amount || v1PositionAfter.active) fail("migration read-back mismatch");

  // ---- Re-credit same route + commitment in v2 ----
  const creditTx = await v2.creditRoute(routeId, amount, commitment32);
  console.log(`v2 creditRoute(${routeId}, ${amount}, ${commitment32}) tx ${creditTx.hash} status ${(await creditTx.wait()).status}`);
  const v2Position = await v2.positions(commitment32);
  console.log(
    `v2 position principal=${v2Position.principal} shares=${v2Position.shares} active=${v2Position.active} ` +
      `totalAssets=${await v2.totalAssets()}`,
  );
  if (!v2Position.active || (await v2.totalAssets()) !== amount) fail("v2 credit read-back mismatch");

  // ---- Supply to Aave ----
  const supplyTx = await v2.supplyToAave(SUPPLY_AMOUNT);
  const supplyReceipt = await supplyTx.wait();
  console.log(`v2 supplyToAave(${SUPPLY_AMOUNT}) tx ${supplyTx.hash} status ${supplyReceipt.status} block ${supplyReceipt.blockNumber}`);

  // ---- Read back final state ----
  const reserveAfter = await pool.getReserveData(BASE_SEPOLIA_USDC);
  const finalState = {
    vaultV2: v2Address,
    liquidUsdc: (await v2.liquidBalance()).toString(),
    aTokenBalance: (await v2.aTokenBalance()).toString(),
    aavePrincipal: (await v2.aavePrincipal()).toString(),
    totalAssets: (await v2.totalAssets()).toString(),
    totalShares: (await v2.totalShares()).toString(),
    sharePrice: (await v2.sharePrice()).toString(),
    supplyRateRay: (await v2.supplyRateRay()).toString(),
    supplyAprPct: (Number(reserveAfter.currentLiquidityRate) / 1e25).toFixed(4),
    deployerEthAfter: ethers.formatEther(await provider.getBalance(deployer.address)),
  };
  console.log("final state:", JSON.stringify(finalState, null, 2));
  if (BigInt(finalState.aTokenBalance) === 0n) fail("aToken balance is zero after supply");
  if (BigInt(finalState.liquidUsdc) !== amount - SUPPLY_AMOUNT) fail("liquid balance mismatch after supply");

  // ---- Record in deployments.json (merge, preserve everything else) ----
  const freshDeployments = JSON.parse(readFileSync(deploymentsPath, "utf8"));
  freshDeployments.evmVaultV2 = v2Address;
  freshDeployments.yield = {
    status: "real, Aave v3 legacy market on Base Sepolia (testnet interest, not simulated)",
    venue: "Aave v3 legacy market, Base Sepolia",
    pool: AAVE_LEGACY_POOL,
    poolAddressesProvider: "0xd449FeD49d9C443688d6816fE6872F21402e41de",
    asset: BASE_SEPOLIA_USDC,
    assetNote:
      "Circle USDC (exact CCTP token). Aave's current official Base Sepolia market lists a faucet test token instead, so it cannot take CCTP-minted USDC; this legacy market lists Circle USDC.",
    aToken: reserve.aTokenAddress,
    aTokenSymbol: await aToken.symbol(),
    reserveActive: active,
    reserveFrozen: frozen,
    reservePaused: paused,
    supplyAprPctAtSupply: finalState.supplyAprPct,
    supplyRateRayAtSupply: finalState.supplyRateRay,
    vaultV2: v2Address,
    vaultV2DeployTx: deployTx.hash,
    positionVerifier: verifierAddress,
    migration: {
      from: v1Address,
      to: v2Address,
      method:
        "real Groth16 withdrawWithProof on v1 with recipient bound to v2 (v1 has no owner transfer-out), then creditRoute with the same routeId and commitment in v2. V1 position closed, nullifier consumed in v1; position active in v2.",
      withdrawTx: withdrawTx.hash,
      creditRouteTx: creditTx.hash,
      routeId,
      commitment: commitment32,
      amountUsdc6dec: amount.toString(),
    },
    supplyTx: supplyTx.hash,
    suppliedUsdc6dec: SUPPLY_AMOUNT.toString(),
    stateAfterSupply: finalState,
    simulatedYieldInV2: "disabled (accrueSimulatedYield reverts in ScrubVaultV2)",
  };
  writeFileSync(deploymentsPath, JSON.stringify(freshDeployments, null, 2) + "\n");
  console.log(`Updated ${deploymentsPath} (evmVaultV2 + yield)`);
}

main().catch((err) => {
  console.error("Failed:", err.shortMessage ?? err.message ?? err);
  process.exit(1);
});
