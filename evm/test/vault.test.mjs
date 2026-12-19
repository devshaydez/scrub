// Local EVM tests for ScrubVault against ganache.
// The position verifier here is MockPositionVerifier — MOCKED, local tests
// only. It checks no proof; these tests cover vault accounting, nullifier
// handling, pause and role checks around the verifier call.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import ganache from "ganache";
import { ethers } from "ethers";
import { compileAll } from "../scripts/compile.mjs";

const artifacts = compileAll();
const USDC = (n) => BigInt(n) * 1_000_000n; // 6 decimals
const field = (n) => ethers.zeroPadValue(ethers.toBeHex(n), 32); // bytes32 field element
const routeId = (label) => ethers.keccak256(ethers.toUtf8Bytes(label));

let shared;

before(async () => {
  const server = ganache.server({ logging: { quiet: true } });
  await server.listen(0);
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${server.address().port}`);
  provider.pollingInterval = 50;
  const [owner, relayer, alice, recipient, attacker, victim] = await Promise.all(
    [0, 1, 2, 3, 4, 5].map((i) => provider.getSigner(i)),
  );
  const deployContract = async (name, signer, ...args) => {
    const a = artifacts[name];
    const contract = await new ethers.ContractFactory(a.abi, a.bytecode, signer).deploy(...args);
    await contract.waitForDeployment();
    return contract;
  };
  shared = { server, provider, owner, relayer, alice, recipient, attacker, victim, deployContract };
});

after(async () => {
  shared.provider.destroy();
  await shared.server.close();
});

/** Fresh contracts per test; returns the shared signers plus new contracts. */
async function fresh() {
  // Deploy fresh contracts per test instead of evm_snapshot/evm_revert:
  // snapshot revert intermittently failed to reset state on CI (a prior
  // test's creditRoute survived, so the next credit reverted), while
  // fresh deployments are deterministic.
  const { owner, relayer, deployContract } = shared;
  const usdc = await deployContract("MockUSDC", owner);
  const verifier = await deployContract("MockPositionVerifier", owner);
  const vault = await deployContract(
    "ScrubVault", owner, await usdc.getAddress(), relayer.address, await verifier.getAddress(),
  );
  return { ...shared, usdc, verifier, vault };
}

/**
 * Assert a call reverts with a specific custom error. Uses staticCall
 * (eth_call) because ganache does not return revert data on estimateGas,
 * so the error name cannot be decoded from a failed transaction send.
 */
async function expectRevert(method, args, errorName) {
  try {
    await method.staticCall(...args);
  } catch (err) {
    assert.equal(err.revert?.name, errorName, `expected revert ${errorName}, got: ${err.message}`);
    return;
  }
  assert.fail(`expected revert ${errorName}, but the call succeeded`);
}

/** Simulate a CCTP mint landing in the vault, then relayer credit. */
async function creditPosition(ctx, { route = "route-1", amount = USDC(100), commitment = field(0xC0FFEE) } = {}) {
  await ctx.usdc.mint(await ctx.vault.getAddress(), amount); // simulated CCTP mint
  const tx = await ctx.vault.connect(ctx.relayer).creditRoute(routeId(route), amount, commitment);
  await tx.wait();
  return { commitment, amount };
}

function withdrawArgs(commitment, nullifier, amount, recipientAddress) {
  const a = [0n, 0n];
  const b = [[0n, 0n], [0n, 0n]];
  const c = [0n, 0n];
  // Assumed public signal order: [commitment, nullifier, amount, recipientField]
  const publicSignals = [BigInt(commitment), BigInt(nullifier), amount, BigInt(recipientAddress)];
  return [a, b, c, publicSignals, recipientAddress];
}

test("compile succeeds and produces deployable bytecode", () => {
  for (const name of ["ScrubVault", "MockUSDC", "MockPositionVerifier"]) {
    assert.ok(artifacts[name].bytecode.length > 2, `${name} bytecode empty`);
    assert.ok(artifacts[name].abi.length > 0, `${name} abi empty`);
  }
});

test("first plain deposit prices 1:1 (share price 1e18)", async () => {
  const ctx = await fresh();
  assert.equal(await ctx.vault.sharePrice(), 10n ** 18n);

  await ctx.usdc.mint(ctx.alice.address, USDC(100));
  await ctx.usdc.connect(ctx.alice).approve(await ctx.vault.getAddress(), USDC(100));
  await ctx.vault.connect(ctx.alice).depositPlain(USDC(100));

  assert.equal(await ctx.vault.balanceOf(ctx.alice.address), USDC(100)); // 100 shares, 6dp
  assert.equal(await ctx.vault.totalShares(), USDC(100));
  assert.equal(await ctx.vault.totalAssets(), USDC(100));
  assert.equal(await ctx.vault.sharePrice(), 10n ** 18n);
});

test("creditRoute records commitment position and mints shares to the vault", async () => {
  const ctx = await fresh();
  const { commitment } = await creditPosition(ctx);

  const position = await ctx.vault.positions(commitment);
  assert.equal(position.principal, USDC(100));
  assert.equal(position.shares, USDC(100));
  assert.equal(position.active, true);
  // Shares are vault-held, not minted to any named depositor.
  assert.equal(await ctx.vault.balanceOf(await ctx.vault.getAddress()), USDC(100));
  assert.equal(await ctx.vault.balanceOf(ctx.alice.address), 0n);
  assert.equal(await ctx.vault.totalAssets(), USDC(100));
});

test("creditRoute is idempotent per routeId: second credit reverts", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);
  // Even with fresh funds in the vault, the same routeId cannot credit twice.
  await ctx.usdc.mint(await ctx.vault.getAddress(), amount);
  await expectRevert(
    ctx.vault.connect(ctx.relayer).creditRoute,
    [routeId("route-1"), amount, field(0xBEEF)],
    "RouteAlreadyCredited",
  );
  // And a commitment can never be reused under a new routeId.
  await expectRevert(
    ctx.vault.connect(ctx.relayer).creditRoute,
    [routeId("route-2"), amount, commitment],
    "CommitmentAlreadyExists",
  );
});

test("non-relayer creditRoute reverts", async () => {
  const ctx = await fresh();
  await ctx.usdc.mint(await ctx.vault.getAddress(), USDC(100));
  await expectRevert(
    ctx.vault.connect(ctx.alice).creditRoute,
    [routeId("route-x"), USDC(100), field(1)],
    "NotRelayer",
  );
  // Owner is not implicitly the relayer either.
  await expectRevert(
    ctx.vault.connect(ctx.owner).creditRoute,
    [routeId("route-x"), USDC(100), field(1)],
    "NotRelayer",
  );
});

test("creditRoute before the mint lands reverts", async () => {
  const ctx = await fresh();
  await expectRevert(
    ctx.vault.connect(ctx.relayer).creditRoute,
    [routeId("route-early"), USDC(100), field(2)],
    "MintNotLanded",
  );
});

test("simulated yield raises share price and is tracked as simulated", async () => {
  const ctx = await fresh();
  await creditPosition(ctx);
  const priceBefore = await ctx.vault.sharePrice();

  // Owner funds simulated yield (operator-funded, labelled simulated).
  await ctx.usdc.mint(ctx.owner.address, USDC(10));
  await ctx.usdc.connect(ctx.owner).approve(await ctx.vault.getAddress(), USDC(10));
  const tx = await ctx.vault.connect(ctx.owner).accrueSimulatedYield(USDC(10));
  const receipt = await tx.wait();

  const priceAfter = await ctx.vault.sharePrice();
  assert.ok(priceAfter > priceBefore, "share price should rise after simulated yield");
  // (110 + 1 virtual) / (100 + 1 virtual) = 111/101, scaled 1e18.
  assert.equal(priceAfter, (111n * 10n ** 18n) / 101n);
  assert.equal(await ctx.vault.totalAssets(), USDC(110));
  assert.equal(await ctx.vault.totalSimulatedYieldAccrued(), USDC(10));
  assert.equal(await ctx.vault.totalShares(), USDC(100)); // no new shares for yield

  const events = receipt.logs
    .map((log) => { try { return ctx.vault.interface.parseLog(log); } catch { return null; } })
    .filter(Boolean)
    .map((e) => e.name);
  assert.ok(events.includes("SimulatedYieldAccrued"), `expected SimulatedYieldAccrued, got ${events}`);
});

test("accrueSimulatedYield by a non-owner/non-relayer reverts", async () => {
  const ctx = await fresh();
  await ctx.usdc.mint(ctx.alice.address, USDC(10));
  await ctx.usdc.connect(ctx.alice).approve(await ctx.vault.getAddress(), USDC(10));
  await expectRevert(ctx.vault.connect(ctx.alice).accrueSimulatedYield, [USDC(10)], "NotOwnerOrRelayer");
});

test("withdrawWithProof (MOCKED verifier) burns shares and pays principal + simulated yield", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);

  await ctx.usdc.mint(ctx.owner.address, USDC(10));
  await ctx.usdc.connect(ctx.owner).approve(await ctx.vault.getAddress(), USDC(10));
  await ctx.vault.connect(ctx.owner).accrueSimulatedYield(USDC(10));

  const expectedPayout = await ctx.vault.convertToAssets(USDC(100));
  assert.ok(expectedPayout > amount, "payout should include simulated yield");

  const nullifier = field(0xABCDEF);
  const tx = await ctx.vault.withdrawWithProof(
    ...withdrawArgs(commitment, nullifier, amount, ctx.recipient.address),
  );
  await tx.wait();

  assert.equal(await ctx.usdc.balanceOf(ctx.recipient.address), expectedPayout);
  assert.equal(await ctx.vault.totalShares(), 0n); // position shares burned
  assert.equal(await ctx.vault.balanceOf(await ctx.vault.getAddress()), 0n);
  assert.equal((await ctx.vault.positions(commitment)).active, false);
  assert.equal(await ctx.vault.usedNullifiers(nullifier), true);
});

test("nullifier reuse reverts", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);
  const nullifier = field(0x1234);
  const args = withdrawArgs(commitment, nullifier, amount, ctx.recipient.address);

  await ctx.vault.withdrawWithProof(...args);
  await expectRevert(ctx.vault.withdrawWithProof, args, "NullifierAlreadyUsed");
});

test("invalid proof (MOCKED verifier returns false) reverts and keeps nullifier unused", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);
  const nullifier = field(0x5678);
  const args = withdrawArgs(commitment, nullifier, amount, ctx.recipient.address);

  await ctx.verifier.setMockResult(false);
  await expectRevert(ctx.vault.withdrawWithProof, args, "InvalidProof");
  assert.equal(await ctx.vault.usedNullifiers(nullifier), false);
  assert.equal((await ctx.vault.positions(commitment)).active, true);

  await ctx.verifier.setMockResult(true);
  await ctx.vault.withdrawWithProof(...args); // same proof now succeeds
  assert.equal(await ctx.usdc.balanceOf(ctx.recipient.address), amount);
});

test("withdrawWithProof rejects recipient and amount mismatches", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);

  // Proof bound to recipient, submitted paying alice instead.
  const boundToRecipient = withdrawArgs(commitment, field(11), amount, ctx.recipient.address);
  boundToRecipient[4] = ctx.alice.address;
  await expectRevert(ctx.vault.withdrawWithProof, boundToRecipient, "RecipientMismatch");

  // Amount signal does not match the recorded principal.
  const wrongAmount = withdrawArgs(commitment, field(12), USDC(99), ctx.recipient.address);
  await expectRevert(ctx.vault.withdrawWithProof, wrongAmount, "AmountMismatch");
});

test("withdrawWithProof reverts when no verifier is set", async () => {
  const ctx = await fresh();
  const bareVault = await ctx.deployContract(
    "ScrubVault", ctx.owner, await ctx.usdc.getAddress(), ctx.relayer.address, ethers.ZeroAddress,
  );
  await ctx.usdc.mint(await bareVault.getAddress(), USDC(100));
  await bareVault.connect(ctx.relayer).creditRoute(routeId("route-bare"), USDC(100), field(0xBA12E));
  await expectRevert(
    bareVault.withdrawWithProof,
    withdrawArgs(field(0xBA12E), field(13), USDC(100), ctx.recipient.address),
    "VerifierNotSet",
  );
});

test("pause blocks creditRoute and withdrawWithProof; unpause restores", async () => {
  const ctx = await fresh();
  const { commitment, amount } = await creditPosition(ctx);

  await ctx.vault.connect(ctx.owner).pause();
  assert.equal(await ctx.vault.paused(), true);

  await ctx.usdc.mint(await ctx.vault.getAddress(), USDC(50));
  await expectRevert(
    ctx.vault.connect(ctx.relayer).creditRoute,
    [routeId("route-paused"), USDC(50), field(21)],
    "VaultPaused",
  );
  await expectRevert(
    ctx.vault.withdrawWithProof,
    withdrawArgs(commitment, field(22), amount, ctx.recipient.address),
    "VaultPaused",
  );
  await expectRevert(ctx.vault.connect(ctx.alice).depositPlain, [USDC(1)], "VaultPaused");

  // Non-owner cannot unpause.
  await expectRevert(ctx.vault.connect(ctx.alice).unpause, [], "NotOwner");

  await ctx.vault.connect(ctx.owner).unpause();
  await ctx.vault.withdrawWithProof(...withdrawArgs(commitment, field(22), amount, ctx.recipient.address));
  assert.equal(await ctx.usdc.balanceOf(ctx.recipient.address), amount);
});

test("first-deposit inflation attack: donation does not dilute the next depositor", async () => {
  const ctx = await fresh();
  const vaultAddress = await ctx.vault.getAddress();

  // Attacker deposits 1 micro-USDC first, then donates 10,000 USDC directly
  // to the vault trying to inflate the share price.
  await ctx.usdc.mint(ctx.attacker.address, USDC(10_000) + 1n);
  await ctx.usdc.connect(ctx.attacker).approve(vaultAddress, 1n);
  await ctx.vault.connect(ctx.attacker).depositPlain(1n);
  await ctx.usdc.connect(ctx.attacker).transfer(vaultAddress, USDC(10_000));

  // Donation is unaccounted: price and accounted assets do not move.
  assert.equal(await ctx.vault.totalAssets(), 1n);
  assert.equal(await ctx.vault.sharePrice(), 10n ** 18n);

  // Victim deposits 100 USDC and gets full 1:1 shares, redeemable in full.
  await ctx.usdc.mint(ctx.victim.address, USDC(100));
  await ctx.usdc.connect(ctx.victim).approve(vaultAddress, USDC(100));
  await ctx.vault.connect(ctx.victim).depositPlain(USDC(100));
  assert.equal(await ctx.vault.balanceOf(ctx.victim.address), USDC(100));

  await ctx.vault.connect(ctx.victim).redeemPlain(USDC(100), ctx.victim.address);
  assert.equal(await ctx.usdc.balanceOf(ctx.victim.address), USDC(100));
});
