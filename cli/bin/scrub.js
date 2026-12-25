#!/usr/bin/env node
// scrub CLI entry point. Plain Node ESM, no build step.
import { cmdAttack, cmdAttest, cmdBreakIt, cmdDemo, cmdErrors, cmdKeygen, cmdRoute, cmdVerify } from '../src/commands.js';

const USAGE = `scrub - Scrub CLI (Stellar testnet)
No stablecoin leaves the treasury unless reserves are proven and oracles agree.

Usage:
  scrub keygen --role attestor|treasurer [--force] [--out <path>]
  scrub attest --report <report.json> [--key <path>]
  scrub route --amount <decimal> --dest base-sepolia --vault <0x...> --nonce <int>
                  [--expiry <unix-seconds>] [--attestation-id <64-hex>] [--key <path>]
  scrub demo
  scrub verify [--router <C...>] [--route <tx-hash-or-route-id>]
  scrub attack
  scrub break-it   live simulations: one-sig, over-limit, stale attestation refused (throwaway account, no keys)
  scrub errors [code]   plain-English contract error registry

Notes:
  - Test keys only. Keys live in cli/keys/ (gitignored); never commit them.
  - attest/route are legacy: they sign locally and refuse submission
    against the current threshold ABI. Use scripts/demo.mjs to submit.
  - Axelar GMP message approved on testnet; LayerZero message sent from Stellar testnet (Base Sepolia delivery pathway not configured by LayerZero). Vault yield is real Aave v3 testnet supply.
  - Env: SCRUB_DEPLOYMENTS, SCRUB_SOURCE_ACCOUNT, STELLAR_BIN,
    SCRUB_RPC_URL, SCRUB_HORIZON_URL.
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        flags[arg.slice(2)] = argv[++i];
      } else {
        flags[arg.slice(2)] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positional, flags } = parseArgs(rest);

  switch (command) {
    case 'keygen':
      return cmdKeygen({ role: flags.role, force: flags.force === true, out: flags.out || null });
    case 'attest':
      return cmdAttest({ reportPath: flags.report, keyPath: flags.key || null });
    case 'route':
      return cmdRoute({
        amount: flags.amount,
        dest: flags.dest || 'base-sepolia',
        vault: flags.vault || null,
        nonce: flags.nonce,
        expiry: flags.expiry ? Number(flags.expiry) : null,
        attestationId: flags['attestation-id'] || null,
        keyPath: flags.key || null,
      });
    case 'demo':
      return cmdDemo();
    case 'verify':
      return cmdVerify({ router: flags.router || null, route: flags.route || null });
    case 'errors':
      return cmdErrors({ code: positional[0] ?? null });
    case 'attack':
      return cmdAttack();
    case 'break-it':
      return cmdBreakIt();
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(USAGE);
      return command === undefined ? 1 : 0;
    default:
      console.error(`unknown command: ${command}\n`);
      console.error(USAGE);
      return 1;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    console.error(`error: ${err.message}`);
    process.exitCode = 1;
  });
