#!/usr/bin/env node
// Fail if a tx hash or address in STATUS.md, README.md or docs/*.md is not
// present in deployments.json. No dependencies, no network.
//
// Extracts Stellar IDs (56-char G/C), EVM addresses (0x + 40 hex) and
// 64-hex hashes (0x-prefixed or bare) from the docs, and the same tokens
// from deployments.json, then compares canonical forms (lowercase, no 0x).
// The four ceremony transcript hashes below are contribution hashes, not
// transaction hashes or addresses, so they are allowlisted explicitly.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const ALLOWLIST = new Set([
  // docs/CEREMONY_TRANSCRIPT.md phase-2 contribution hashes (not txs).
  "4df9e3a22be31e64aa29a8c92e35ab1143d51df5ee619115d5ffeff4c9ab3fcb",
  "ada7a2100242b87c7a94350f6654a879c7c2d2a8c9fe142a7897e9f0a3ef2022",
  "1d14e5e082c9109c4b6fa3883e2083540d4899c1954b49b7067e7ade8c42302b",
  "092e5059a8591059658a1174a2bb8953a480c977a3d062a833dfeb7fd144b0c1",
  // External mainnet addresses for the read-only Reflector check
  // (scripts/mainnet-readonly.mjs); NOT Scrub deployments. Scrub is
  // testnet only. Reflector mainnet oracle, then the placeholder
  // simulation source account (sequence number only, never signs).
  "cafjzqwsed6yawzu3gwrtocnppcgbn32l7qv43xx5lzlftk6jln34dln",
  "ga5zsejyb37jrc5avcia5mop4rhtm335x2kgx3ihojapp5re34k4kzvn",
  // Franklin Templeton BENJI issuer on Stellar mainnet, cited in
  // docs/MARKET.md from the issuer contracts page; market example only,
  // not a Scrub deployment or customer.
  "gbhngllie3kwgkchikmhj5hvzhyik7wtbe4qf5plakl4cjgseu7hziw5",
]);

const TOKEN =
  /(?<![A-Z2-7])[GC][A-Z2-7]{55}(?![A-Z2-7])|(?<![0-9a-fA-F])0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})(?![0-9a-fA-F])|(?<![0-9a-fA-Fx])[0-9a-fA-F]{64}(?![0-9a-fA-F])/g;

const canon = (v) => v.toLowerCase().replace(/^0x/, "");

const deployments = fs.readFileSync(path.join(ROOT, "deployments.json"), "utf8");
const known = new Set([...deployments.matchAll(TOKEN)].map((m) => canon(m[0])));

const files = [
  "STATUS.md",
  "README.md",
  ...fs
    .readdirSync(path.join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => `docs/${f}`),
];

const errors = [];
let checked = 0;
for (const file of files) {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  text.split("\n").forEach((lineText, i) => {
    for (const m of lineText.matchAll(TOKEN)) {
      checked++;
      const c = canon(m[0]);
      if (!known.has(c) && !ALLOWLIST.has(c))
        errors.push(`${file}:${i + 1}: hash/address not in deployments.json: ${m[0]}`);
    }
  });
}

console.log(`checked ${checked} hashes/addresses in ${files.length} files against deployments.json`);
for (const e of errors) console.log(`ERROR   ${e}`);
console.log(`\n${errors.length} errors`);
process.exit(errors.length ? 1 : 0);
