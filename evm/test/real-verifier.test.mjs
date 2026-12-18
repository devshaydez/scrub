// Real Groth16 position verifier integration test (local ganache).
// Unlike vault.test.mjs (MockPositionVerifier, MOCKED), this deploys the
// snarkjs-generated ScrubPositionVerifier from the position circuit and
// withdraws with a real proof. The USDC mint into the vault is simulated
// locally; the real CCTP mint landed on Base Sepolia (see deployments.json)
// but the vault contract itself is not deployed there yet (no free ETH
// faucet access at build time), so vault deployment is labeled local-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import ganache from "ganache";
import { ethers } from "ethers";
import { compileAll } from "../scripts/compile.mjs";
import { generatePositionProof, terminateProvingCurve } from "../../circuits/lib/scrub-zk.mjs";

const artifacts = compileAll();

test("creditRoute + withdrawWithProof with real Groth16 verifier, nullifier single-use", async () => {
  const server = ganache.server({ logging: { quiet: true } });
  await server.listen(0);
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${server.address().port}`);
  provider.pollingInterval = 50;
  try {
    const [owner, relayer, recipient] = await Promise.all(
      [0, 1, 2].map((i) => provider.getSigner(i)),
    );
    const deploy = async (name, signer, ...args) => {
      const a = artifacts[name];
      const c = await new ethers.ContractFactory(a.abi, a.bytecode, signer).deploy(...args);
      await c.waitForDeployment();
      return c;
    };
    const usdc = await deploy("MockUSDC", owner);
    const verifier = await deploy("ScrubPositionVerifier", owner);
    const vault = await deploy(
      "ScrubVault", owner, await usdc.getAddress(), relayer.address, await verifier.getAddress(),
    );

    // Amount matches the real CCTP mint: 4.94 USDC (6 decimals).
    const amount = 4_940_000n;
    const { proof, publicSignals, commitment } = await generatePositionProof({
      secret: "424242424242424242424242",
      salt: "98765432109876543210",
      amount: amount.toString(),
      recipient: BigInt(recipient.address).toString(),
    });
    const commitment32 = ethers.zeroPadValue(ethers.toBeHex(BigInt(commitment)), 32);
    // Real route id from the Stellar CCTP route (deployments.json).
    const routeId = "0x064fc41f4219c53af599b4f07b5bfb4aa27db9ea1733664555ffa78d5b02631e";

    await usdc.mint(await vault.getAddress(), amount); // simulated mint landing
    await (await vault.connect(relayer).creditRoute(routeId, amount, commitment32)).wait();

    const a = [BigInt(proof.pi_a[0]), BigInt(proof.pi_a[1])];
    const b = [
      [BigInt(proof.pi_b[0][1]), BigInt(proof.pi_b[0][0])],
      [BigInt(proof.pi_b[1][1]), BigInt(proof.pi_b[1][0])],
    ];
    const c = [BigInt(proof.pi_c[0]), BigInt(proof.pi_c[1])];
    const signals = publicSignals.map(BigInt);

    const before = await usdc.balanceOf(recipient.address);
    await (await vault.withdrawWithProof(a, b, c, signals, recipient.address)).wait();
    const after = await usdc.balanceOf(recipient.address);
    assert.equal(after - before, amount);

    // Nullifier reuse must revert.
    await assert.rejects(
      vault.withdrawWithProof.staticCall(a, b, c, signals, recipient.address),
      /NullifierAlreadyUsed|revert/,
    );
  } finally {
    provider.destroy();
    await Promise.race([
      server.close(),
      new Promise((res) => setTimeout(res, 3000)),
    ]);
    // snarkjs/ffjavascript proving workers keep the event loop alive
    // forever; without this the test process never exits after passing
    // (the CI hang). Terminate them so node --test can finish.
    await terminateProvingCurve();
  }
});
