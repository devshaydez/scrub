// Local EVM tests for ScrubVaultV2 real-yield wiring against ganache.
// The Aave pool here is MockAavePool — MOCKED, local tests only; it
// mirrors aToken scaled-balance / liquidity-index maths so the vault's
// supply, yield-sync and auto-recall accounting can be tested offline.
// The real deployment supplies Circle USDC to the real Aave v3 legacy
// market on Base Sepolia (see deployments.json "yield").
// The position verifier is MockPositionVerifier — MOCKED as in
// vault.test.mjs; real-proof withdrawal is covered there and in
// real-verifier.test.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import ganache from "ganache";
import { ethers } from "ethers";
import { compileAll } from "../scripts/compile.mjs";

const artifacts = compileAll();
const USDC = (n) => BigInt(n) * 1_000_000n;
const field = (n) => ethers.zeroPadValue(ethers.toBeHex(n), 32);
const routeId = (label) => ethers.keccak256(ethers.toUtf8Bytes(label));

let shared;

before(async () => {
  const server = ganache.server({ logging: { quiet: true } });
  await server.listen(0);
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${server.address().port}`);
  provider.pollingInterval = 50;
  const [owner, relayer, alice, recipient] = await Promise.all(
    [0, 1, 2, 3].map((i) => provider.getSigner(i)),
  );
  const deployContract = async (name, signer, ...args) => {
    const a = artifacts[name];
    const contract = await new ethers.ContractFactory(a.abi, a.bytecode, signer).deploy(...args);
    await contract.waitForDeployment();
    return contract;
  };
  shared = { server, provider, owner, relayer, alice, recipient, deployContract };
});

after(async () => {
  shared.provider.destroy();
  await shared.server.close();
});

async function fresh() {
  // Deploy fresh contracts per test instead of evm_snapshot/evm_revert:
  // snapshot revert intermittently failed to reset state on CI in
  // vault.test.mjs (a prior test's creditRoute survived), while fresh
  // deployments are deterministic.
  const { provider, owner, relayer, deployContract } = shared;
  const usdc = await deployContract("MockUSDC", owner);
  const pool = await deployContract("MockAavePool", owner, await usdc.getAddress());
  const verifier = await deployContract("MockPositionVerifier", owner);
  const vault = await deployContract(
    "ScrubVaultV2", owner,
    await usdc.getAddress(), relayer.address, await verifier.getAddress(), await pool.getAddress(),
  );
  const aToken = new ethers.Contract(
    await vault.aToken(),
    ["function balanceOf(address) view returns (uint256)"],
    provider,
  );
  return { ...shared, usdc, pool, verifier, vault, aToken };
}

async function expectRevert(method, args, errorName) {
  try {
    await method.staticCall(...args);
  } catch (err) {
    assert.equal(err.revert?.name, errorName, `expected revert ${errorName}, got: ${err.message}`);
    return;
  }
  assert.fail(`expected revert ${errorName}, but the call succeeded`);
}

/** Credit a routed position of `amount` (simulated CCTP mint landing). */
async function creditPosition(ctx, { route = "route-1", amount = USDC(100), commitment = field(0xC0FFEE) } = {}) {
  await ctx.usdc.mint(await ctx.vault.getAddress(), amount);
  await (await ctx.vault.connect(ctx.relayer).creditRoute(routeId(route), amount, commitment)).wait();
  return { commitment, amount };
}

function withdrawArgs(commitment, nullifier, amount, recipientAddress) {
  const a = [0n, 0n];
  const b = [[0n, 0n], [0n, 0n]];
  const c = [0n, 0n];
  const publicSignals = [BigInt(commitment), BigInt(nullifier), amount, BigInt(recipientAddress)];
  return [a, b, c, publicSignals, recipientAddress];
}

test("constructor binds aToken from pool reserve data; unlisted asset reverts", async () => {
  const ctx = await fresh();
  assert.equal(await ctx.vault.aToken(), await ctx.pool.mockAToken());
  assert.equal(await ctx.vault.pool(), await ctx.pool.getAddress());
  // A pool with no reserve for the asset cannot be wired up.
  const otherUsdc = await ctx.deployContract("MockUSDC", ctx.owner);
  await assert.rejects(
    ctx.deployContract(
      "ScrubVaultV2", ctx.owner,
      await otherUsdc.getAddress(), ctx.relayer.address, await ctx.verifier.getAddress(),
      await ctx.pool.getAddress(),
    ),
    /ReserveNotListed|revert/,
  );
});

test("supplyToAave moves liquid USDC into aTokens; totalAssets unchanged", async () => {
  const ctx = await fresh();
  await creditPosition(ctx); // 100 USDC position
  const vaultAddress = await ctx.vault.getAddress();

  const tx = await ctx.vault.connect(ctx.owner).supplyToAave(USDC(80));
  const receipt = await tx.wait();

  assert.equal(await ctx.vault.liquidBalance(), USDC(20));
  assert.equal(await ctx.vault.aTokenBalance(), USDC(80));
  assert.equal(await ctx.aToken.balanceOf(vaultAddress), USDC(80));
  assert.equal(await ctx.vault.aavePrincipal(), USDC(80));
  assert.equal(await ctx.vault.totalAssets(), USDC(100));
  assert.equal(await ctx.vault.sharePrice(), 10n ** 18n);

  const events = receipt.logs
    .map((log) => { try { return ctx.vault.interface.parseLog(log); } catch { return null; } })
    .filter(Boolean)
    .map((e) => e.name);
  assert.ok(events.includes("SuppliedToAave"), `expected SuppliedToAave, got ${events}`);
});

test("supplyToAave is owner-only, pause-blocked, and capped at liquid balance", async () => {
  const ctx = await fresh();
  await creditPosition(ctx);
  await expectRevert(ctx.vault.connect(ctx.alice).supplyToAave, [USDC(1)], "NotOwner");
  await expectRevert(ctx.vault.connect(ctx.owner).supplyToAave, [USDC(101)], "InsufficientLiquidBalance");
  await expectRevert(ctx.vault.connect(ctx.owner).supplyToAave, [0n], "ZeroAmount");

  await ctx.vault.connect(ctx.owner).pause();
  await expectRevert(ctx.vault.connect(ctx.owner).supplyToAave, [USDC(1)], "VaultPaused");
  // Recall (de-risking) stays available while paused.
  await ctx.vault.connect(ctx.owner).unpause();
  await ctx.vault.connect(ctx.owner).supplyToAave(USDC(50));
  await ctx.vault.connect(ctx.owner).pause();
  await (await ctx.vault.connect(ctx.owner).withdrawFromAave(USDC(50))).wait();
  assert.equal(await ctx.vault.liquidBalance(), USDC(100));
});

test("real yield: index growth raises totalAssets and share price, syncs once", async () => {
  const ctx = await fresh();
  await creditPosition(ctx);
  await ctx.vault.connect(ctx.owner).supplyToAave(USDC(80));

  // MOCKED interest: +10% index on 80 supplied = +8 yield. Fund the mock
  // pool with the underlying interest it must pay out.
  await ctx.usdc.mint(await ctx.pool.getAddress(), USDC(8));
  await ctx.pool.growIndexBps(1000);

  assert.equal(await ctx.vault.aTokenBalance(), USDC(88));
  assert.equal(await ctx.vault.unsyncedYield(), USDC(8));
  assert.equal(await ctx.vault.totalAssets(), USDC(108)); // 20 liquid + 88 aToken
  assert.ok((await ctx.vault.sharePrice()) > 10n ** 18n);

  // Next accounting change syncs yield into accountedAssets exactly once.
  await ctx.usdc.mint(ctx.alice.address, USDC(108));
  await ctx.usdc.connect(ctx.alice).approve(await ctx.vault.getAddress(), USDC(108));
  await ctx.vault.connect(ctx.alice).depositPlain(USDC(108));

  assert.equal(await ctx.vault.totalRealYieldAccrued(), USDC(8));
  assert.equal(await ctx.vault.unsyncedYield(), 0n);
  assert.equal(await ctx.vault.aavePrincipal(), USDC(88)); // rebased
  assert.equal(await ctx.vault.totalAssets(), USDC(216));
  // Alice bought in at the post-yield price: (108+1)/(100+1) per share,
  // so 108 assets mint floor(108 * 101 / 109) shares, not 108.
  assert.equal(await ctx.vault.balanceOf(ctx.alice.address), (USDC(108) * 101n) / 109n);
});

test("withdrawWithProof auto-recalls from Aave and pays principal + real yield", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);
  await ctx.vault.connect(ctx.owner).supplyToAave(USDC(95)); // only 5 liquid
  await ctx.usdc.mint(await ctx.pool.getAddress(), USDC(10));
  await ctx.pool.growIndexBps(1053); // ~+10% on 95 -> aToken ~104.5

  const expectedPayout = await ctx.vault.convertToAssets(USDC(100));
  assert.ok(expectedPayout > amount, "payout should include real yield");
  assert.ok((await ctx.vault.liquidBalance()) < expectedPayout, "liquid alone cannot cover payout");

  const tx = await ctx.vault.withdrawWithProof(
    ...withdrawArgs(commitment, field(0xABCDEF), amount, ctx.recipient.address),
  );
  await tx.wait();

  assert.equal(await ctx.usdc.balanceOf(ctx.recipient.address), expectedPayout);
  assert.equal((await ctx.vault.positions(commitment)).active, false);
  assert.equal(await ctx.vault.totalShares(), 0n);
  // Residual (virtual-offset dust) stays accounted and backed, up to
  // aToken scaled-balance rounding of a few wei (same on real Aave).
  const backing = (await ctx.vault.liquidBalance()) + (await ctx.vault.aTokenBalance());
  assert.ok(backing + 100n >= (await ctx.vault.totalAssets()), "backing must cover totalAssets");
});

test("redeemPlain auto-recalls from Aave when liquid is short", async () => {
  const ctx = await fresh();
  await ctx.usdc.mint(ctx.alice.address, USDC(100));
  await ctx.usdc.connect(ctx.alice).approve(await ctx.vault.getAddress(), USDC(100));
  await ctx.vault.connect(ctx.alice).depositPlain(USDC(100));
  await ctx.vault.connect(ctx.owner).supplyToAave(USDC(90)); // 10 liquid

  await ctx.vault.connect(ctx.alice).redeemPlain(USDC(100), ctx.alice.address);
  assert.equal(await ctx.usdc.balanceOf(ctx.alice.address), USDC(100));
  assert.equal(await ctx.vault.totalAssets(), 0n);
});

test("withdrawFromAave recalls principal + yield into the vault only", async () => {
  const ctx = await fresh();
  await creditPosition(ctx);
  await ctx.vault.connect(ctx.owner).supplyToAave(USDC(80));
  await ctx.usdc.mint(await ctx.pool.getAddress(), USDC(8));
  await ctx.pool.growIndexBps(1000); // aToken 88

  await expectRevert(ctx.vault.connect(ctx.alice).withdrawFromAave, [USDC(1)], "NotOwner");

  const ownerUsdcBefore = await ctx.usdc.balanceOf(ctx.owner.address);
  await (await ctx.vault.connect(ctx.owner).withdrawFromAave(ethers.MaxUint256)).wait();

  assert.equal(await ctx.vault.aTokenBalance(), 0n);
  assert.equal(await ctx.vault.aavePrincipal(), 0n);
  assert.equal(await ctx.vault.liquidBalance(), USDC(108)); // 20 + 88 recalled
  assert.equal(await ctx.vault.totalAssets(), USDC(108));
  assert.equal(await ctx.vault.totalRealYieldAccrued(), USDC(8));
  // Owner cannot pull vault funds to themselves via the strategy.
  assert.equal(await ctx.usdc.balanceOf(ctx.owner.address), ownerUsdcBefore);
});

test("creditRoute backing check counts aToken balance after supply", async () => {
  const ctx = await fresh();
  await creditPosition(ctx);
  await ctx.vault.connect(ctx.owner).supplyToAave(USDC(100)); // 0 liquid

  // Second route mint lands (50 liquid); backing = 50 + 100 aToken must
  // cover accounted 100 + 50. A liquid-only check would wrongly revert.
  await creditPosition(ctx, { route: "route-2", amount: USDC(50), commitment: field(0xBEEF) });
  assert.equal(await ctx.vault.totalAssets(), USDC(150));
  assert.equal(await ctx.vault.liquidBalance(), USDC(50));
});

test("accrueSimulatedYield is disabled in v2", async () => {
  const ctx = await fresh();
  await creditPosition(ctx);
  await ctx.usdc.mint(ctx.owner.address, USDC(10));
  await ctx.usdc.connect(ctx.owner).approve(await ctx.vault.getAddress(), USDC(10));
  await expectRevert(
    ctx.vault.connect(ctx.owner).accrueSimulatedYield, [USDC(10)], "SimulatedYieldDisabledInV2",
  );
  assert.equal(await ctx.vault.totalSimulatedYieldAccrued(), 0n);
});

test("supplyRateRay reads the pool reserve rate", async () => {
  const ctx = await fresh();
  await ctx.pool.setLiquidityRate(12469894388660840164638166n); // ~1.247% ray
  assert.equal(await ctx.vault.supplyRateRay(), 12469894388660840164638166n);
});
