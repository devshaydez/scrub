// Relay a Circle CCTP mint on Base Sepolia for a Stellar-side burn.
//
// Flow: the Scrub router burns USDC on Stellar testnet via CCTP
// (Stellar domain 27) with the vault as mintRecipient. Circle's attestation
// service then signs the burn message. This script polls the sandbox
// attestation API for that burn tx, and once the attestation is complete
// calls receiveMessage(message, attestation) on Base Sepolia's
// MessageTransmitterV2 (CCTP domain 6), which mints USDC to the
// mintRecipient (the vault). Afterwards the relayer calls
// ScrubVault.creditRoute() to record the position.
//
// Anyone can call receiveMessage; the minted USDC goes to the burn's
// mintRecipient regardless of who relays. The relaying key only pays gas,
// so it needs Base Sepolia faucet ETH. Testnet USDC on the Stellar side
// (getting it and burning it) is the coordinator's piece, not this script.
//
// Usage:
//   RELAYER_PRIVATE_KEY=<testnet-key> BASE_SEPOLIA_RPC_URL=https://sepolia.base.org \
//     node scripts/cctp-mint.mjs --tx <stellar-burn-tx-hash>
//   node scripts/cctp-mint.mjs --tx <hash> --check-only   # attestation only, no key, no tx
// Options:
//   --poll-seconds <n>   attestation poll interval (default 10)
//   --timeout-seconds <n> give up after n seconds (default 1800)
import { ethers } from "ethers";

const STELLAR_DOMAIN = 27;
const BASE_SEPOLIA_CHAIN_ID = 84532n;
const MESSAGE_TRANSMITTER_V2 = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275";
const IRIS_SANDBOX = "https://iris-api-sandbox.circle.com";

const TRANSMITTER_ABI = [
  "function receiveMessage(bytes message, bytes attestation) external returns (bool)",
];

function parseArgs(argv) {
  const args = { pollSeconds: 10, timeoutSeconds: 1800, checkOnly: false, tx: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--tx") args.tx = argv[++i];
    else if (a === "--poll-seconds") args.pollSeconds = Number(argv[++i]);
    else if (a === "--timeout-seconds") args.timeoutSeconds = Number(argv[++i]);
    else if (a === "--check-only") args.checkOnly = true;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }
  return args;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchAttestation(stellarTxHash) {
  const url = `${IRIS_SANDBOX}/v2/messages/${STELLAR_DOMAIN}?transactionHash=${encodeURIComponent(stellarTxHash)}`;
  const res = await fetch(url);
  if (res.status === 404) return { status: "not_found", url };
  if (!res.ok) throw new Error(`Circle attestation API returned HTTP ${res.status} for ${url}`);
  const body = await res.json();
  const message = body?.messages?.[0];
  if (!message) return { status: "not_found", url };
  return { status: message.status, message: message.message, attestation: message.attestation, url };
}

async function waitForAttestation(stellarTxHash, pollSeconds, timeoutSeconds) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  for (;;) {
    const result = await fetchAttestation(stellarTxHash);
    const stamp = new Date().toISOString();
    if (result.status === "complete" && result.message && result.attestation) {
      console.log(`[${stamp}] attestation complete for Stellar burn ${stellarTxHash}`);
      return result;
    }
    console.log(
      `[${stamp}] attestation status: ${result.status} (waiting; Circle needs Stellar finality + signing). ` +
        `Polling again in ${pollSeconds}s...`,
    );
    if (Date.now() + pollSeconds * 1000 > deadline) {
      throw new Error(
        `Timed out after ${timeoutSeconds}s waiting for Circle attestation (last status: ${result.status}). ` +
          `Check the burn tx hash and that it was a CCTP burn on Stellar testnet (domain ${STELLAR_DOMAIN}), then re-run; ` +
          `this script is safe to re-run.`,
      );
    }
    await sleep(pollSeconds * 1000);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.tx) {
    console.error("Missing required argument: --tx <stellar-burn-tx-hash>");
    console.error("Usage: node scripts/cctp-mint.mjs --tx <stellar-burn-tx-hash> [--check-only]");
    process.exit(1);
  }

  if (!args.checkOnly) {
    const missing = [];
    if (!process.env.BASE_SEPOLIA_RPC_URL) missing.push("BASE_SEPOLIA_RPC_URL (e.g. https://sepolia.base.org)");
    if (!process.env.RELAYER_PRIVATE_KEY) missing.push("RELAYER_PRIVATE_KEY (testnet key with Base Sepolia faucet ETH for gas)");
    if (missing.length > 0) {
      console.error("Refusing to relay mint: missing required environment variable(s):");
      for (const m of missing) console.error(`  - ${m}`);
      console.error("Or run with --check-only to only fetch the attestation (no key needed).");
      process.exit(1);
    }
  }

  const { message, attestation } = await waitForAttestation(args.tx, args.pollSeconds, args.timeoutSeconds);
  console.log(`message:     ${message}`);
  console.log(`attestation: ${attestation}`);

  if (args.checkOnly) {
    console.log("Check-only mode: attestation is complete; no transaction sent.");
    console.log("Re-run without --check-only (with RELAYER_PRIVATE_KEY set) to relay the mint.");
    return;
  }

  const provider = new ethers.JsonRpcProvider(process.env.BASE_SEPOLIA_RPC_URL);
  const network = await provider.getNetwork();
  if (network.chainId !== BASE_SEPOLIA_CHAIN_ID) {
    console.error(`Refusing to relay: RPC chainId is ${network.chainId}, expected Base Sepolia ${BASE_SEPOLIA_CHAIN_ID}.`);
    process.exit(1);
  }
  const relayer = new ethers.Wallet(process.env.RELAYER_PRIVATE_KEY, provider);
  const balance = await provider.getBalance(relayer.address);
  console.log(`Relayer: ${relayer.address} (balance ${ethers.formatEther(balance)} ETH)`);
  if (balance === 0n) {
    console.error("Refusing to relay: relayer has 0 ETH on Base Sepolia. Fund it from a faucet first.");
    process.exit(1);
  }

  const transmitter = new ethers.Contract(MESSAGE_TRANSMITTER_V2, TRANSMITTER_ABI, relayer);
  console.log(`Calling receiveMessage on MessageTransmitterV2 ${MESSAGE_TRANSMITTER_V2} (Base Sepolia, CCTP domain 6)...`);
  let tx;
  try {
    tx = await transmitter.receiveMessage(message, attestation);
  } catch (err) {
    console.error("receiveMessage failed to send:", err.shortMessage ?? err.message ?? err);
    console.error("If the nonce was already used, this mint was already relayed; check the vault USDC balance.");
    process.exit(1);
  }
  console.log(`Mint tx submitted: ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`Mint tx hash: ${receipt.hash} (block ${receipt.blockNumber}, status ${receipt.status})`);
  if (receipt.status !== 1) {
    console.error("Mint transaction reverted. If the nonce was already used, the mint was already relayed.");
    process.exit(1);
  }
  console.log("USDC minted to the burn's mintRecipient (the vault). Next step: relayer calls");
  console.log("ScrubVault.creditRoute(routeId, mintedAmount, commitment) to record the position.");
}

main().catch((err) => {
  console.error("cctp-mint failed:", err.shortMessage ?? err.message ?? err);
  process.exit(1);
});
