// Local tests for ScrubAxelarReceiver against a mock gateway (MOCKED,
// local only). Real execution is proven on Base Sepolia via the live
// Axelar gateway; see deployments.json "axelar".
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import ganache from "ganache";
import { ethers } from "ethers";
import { compileAll } from "../scripts/compile.mjs";

const artifacts = compileAll();
let server, provider, owner, relayer, gateway, receiver;

before(async () => {
  server = ganache.server({ logging: { quiet: true } });
  await server.listen(0);
  provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${server.address().port}`);
  provider.pollingInterval = 50;
  [owner, relayer] = await Promise.all([0, 1].map((i) => provider.getSigner(i)));
  const deploy = async (name, signer, ...args) => {
    const a = artifacts[name];
    const c = await new ethers.ContractFactory(a.abi, a.bytecode, signer).deploy(...args);
    await c.waitForDeployment();
    return c;
  };
  gateway = await deploy("MockAxelarGateway", owner);
  receiver = await deploy(
    "ScrubAxelarReceiver", owner,
    await gateway.getAddress(), ethers.keccak256(ethers.toUtf8Bytes("stellar-2026-q1-2")), ethers.keccak256(ethers.toUtf8Bytes("CCUS4TIBHJ76677IABSB3HBKC7BGK5CPD577EMLLR43XGU3GJ562R6ON")),
  );
});

after(async () => {
  provider.destroy();
  await server.close();
});

test("execute records route after gateway approval", async () => {
  const routeId = ethers.keccak256(ethers.toUtf8Bytes("route-axelar-1"));
  const commandId = ethers.keccak256(ethers.toUtf8Bytes("cmd-1"));
  await (await gateway.approve(commandId)).wait();
  await (await receiver.connect(relayer).execute(
    commandId, "stellar-2026-q1-2",
    "CCUS4TIBHJ76677IABSB3HBKC7BGK5CPD577EMLLR43XGU3GJ562R6ON", routeId,
  )).wait();
  assert.equal(await receiver.executedCount(), 1n);
  assert.equal(await receiver.lastRouteId(), routeId);
  assert.equal(await receiver.executedRoutes(routeId), true);
});

test("execute reverts without gateway approval", async () => {
  const routeId = ethers.keccak256(ethers.toUtf8Bytes("route-axelar-2"));
  const commandId = ethers.keccak256(ethers.toUtf8Bytes("cmd-2"));
  await assert.rejects(
    receiver.connect(relayer).execute.staticCall(
      commandId, "stellar-2026-q1-2",
      "CCUS4TIBHJ76677IABSB3HBKC7BGK5CPD577EMLLR43XGU3GJ562R6ON", routeId,
    ),
  );
});

test("execute reverts for untrusted source", async () => {
  const routeId = ethers.keccak256(ethers.toUtf8Bytes("route-axelar-3"));
  const commandId = ethers.keccak256(ethers.toUtf8Bytes("cmd-3"));
  await (await gateway.approve(commandId)).wait();
  await assert.rejects(
    receiver.connect(relayer).execute.staticCall(
      commandId, "stellar-2026-q1-2", "CATTACKER", routeId,
    ),
  );
});
