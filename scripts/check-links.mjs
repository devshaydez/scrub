#!/usr/bin/env node
// Link/hash audit for judge-facing files. No dependencies, no network.
//
// Extracts Stellar contract/account IDs, 64-hex hashes (Stellar tx, EVM tx,
// route/attestation IDs), EVM addresses and URLs from README.md, STATUS.md,
// deployments.json, cli/README.md, frontend/, dashboard/ and evm/README.md, then checks:
//   - format (length/charset, lowercase Stellar hashes, 0x lengths)
//   - cross-file consistency (same hash spelled the same way everywhere,
//     near-duplicate hashes/IDs that look like one-character typos)
//   - explorer URL patterns (stellar.expert testnet, sepolia.basescan,
//     testnet.axelarscan) and that IDs embedded in URLs exist in the corpus
// IDs that appear outside deployments.json are listed as INFO (oracle and
// third-party contracts legitimately live only in prose), not errors.
// Exit code 1 if any ERROR is found.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
function walkFiles(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walkFiles(rel, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(rel);
  }
  return out.sort();
}
const FILES = [
  "README.md",
  "STATUS.md",
  "deployments.json",
  "cli/README.md",
  "evm/README.md",
  "docs/DETAILS.md",
  "docs/EVIDENCE.md",
  "docs/LIMITS.md",
  "docs/MESSAGING_RAILS.md",
  "frontend/index.html",
  ...walkFiles("frontend/src", [".js", ".jsx", ".css"]),
  ...fs
    .readdirSync(path.join(ROOT, "dashboard"))
    .filter((f) => /\.(md|html|js|css)$/.test(f))
    .sort()
    .map((f) => `dashboard/${f}`),
];

const errors = [];
const warnings = [];
const infos = [];
const occurrences = []; // {kind, value, file, line}

function record(kind, value, file, line) {
  occurrences.push({ kind, value, file, line });
}

for (const file of FILES) {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  if (file.endsWith(".json")) {
    try {
      JSON.parse(text);
    } catch (e) {
      errors.push(`${file}: invalid JSON: ${e.message}`);
    }
  }
  text.split("\n").forEach((lineText, i) => {
    const line = i + 1;
    // URLs (strip trailing prose punctuation / markdown closers)
    for (const m of lineText.matchAll(/https?:\/\/[^\s)"'<>`]+/g)) {
      const url = m[0].replace(/[.,;:]+$/, "");
      record("url", url, file, line);
      try {
        new URL(url);
      } catch {
        errors.push(`${file}:${line}: unparseable URL ${url}`);
      }
    }
    // Stellar IDs: 56 chars, base32, G (account) or C (contract). Catch
    // 55/57-char near misses too so a dropped character is an error.
    for (const m of lineText.matchAll(/(?<![A-Z2-7])[GC][A-Z2-7]{53,57}(?![A-Z2-7])/g)) {
      record("stellar-id", m[0], file, line);
      if (m[0].length !== 56)
        errors.push(`${file}:${line}: Stellar ID length ${m[0].length} != 56: ${m[0]}`);
    }
    // 0x-prefixed hex: must be 40 (address) or 64 (hash) hex chars.
    for (const m of lineText.matchAll(/(?<![0-9a-fA-F])0x[0-9a-fA-F]+(?![0-9a-fA-F])/g)) {
      const hex = m[0].slice(2);
      if (hex.length === 40) record("evm-address", m[0], file, line);
      else if (hex.length === 64) record("hash64", m[0], file, line);
      // Near-miss lengths look like a truncated/padded address or hash.
      // Other lengths are legit hex data (CCTP message/attestation blobs,
      // LayerZero options, 4-byte error selectors) and are ignored.
      else if ((hex.length >= 36 && hex.length <= 41) || (hex.length >= 60 && hex.length <= 68))
        errors.push(`${file}:${line}: 0x hex length ${hex.length} is neither 40 nor 64: ${m[0]}`);
    }
    // Bare 64-hex (Stellar tx / route id / wasm hash). Word-boundary style
    // guards keep long hex blobs (CCTP message) from matching in slices.
    for (const m of lineText.matchAll(/(?<![0-9a-fA-Fx])[0-9a-fA-F]{64}(?![0-9a-fA-F])/g)) {
      record("hash64", m[0], file, line);
      if (m[0] !== m[0].toLowerCase())
        warnings.push(`${file}:${line}: bare 64-hex not lowercase: ${m[0]}`);
    }
  });
}

// Explorer URL patterns + embedded ID must exist somewhere in the corpus.
const known = new Set(
  occurrences
    .filter((o) => o.kind !== "url")
    .map((o) => o.value.toLowerCase().replace(/^0x/, ""))
);
const EXPLORERS = [
  [/^https:\/\/stellar\.expert\/explorer\/testnet\/(tx|contract|account)\/([A-Za-z0-9]+)$/, "stellar.expert testnet"],
  [/^https:\/\/sepolia\.basescan\.org\/(tx|address)\/(0x[0-9a-fA-F]+)$/, "sepolia.basescan"],
  [/^https:\/\/testnet\.axelarscan\.io\/gmp\/([0-9a-fA-F]+)$/, "testnet.axelarscan"],
];
for (const o of occurrences.filter((x) => x.kind === "url")) {
  if (/stellar\.expert|basescan|axelarscan|layerzeroscan/.test(o.value)) {
    const hit = EXPLORERS.find(([re]) => re.test(o.value));
    // Explorer URLs built by concatenation may end in "/": that is a template,
    // not a link to a specific ID.
    const isTemplate = o.value.endsWith("/");
    if (!hit && !isTemplate) {
      errors.push(`${o.file}:${o.line}: explorer URL matches no known pattern: ${o.value}`);
    } else if (hit) {
      const id = o.value.match(hit[0]).at(-1).toLowerCase().replace(/^0x/, "");
      if (!known.has(id))
        warnings.push(`${o.file}:${o.line}: ${hit[1]} URL ID not found elsewhere in corpus: ${o.value}`);
    }
  }
  if (o.value.startsWith("http://") && !o.value.includes("localhost") && !o.value.includes("127.0.0.1"))
    warnings.push(`${o.file}:${o.line}: plain http URL: ${o.value}`);
}

// Cross-file spelling consistency: same canonical value, different spelling
// (case / 0x prefix differences for the same 64-hex are flagged).
const byCanonical = new Map();
for (const o of occurrences) {
  if (o.kind === "url") continue;
  const canon = o.value.toLowerCase().replace(/^0x/, "");
  if (!byCanonical.has(canon)) byCanonical.set(canon, new Map());
  const spellings = byCanonical.get(canon);
  if (!spellings.has(o.value)) spellings.set(o.value, []);
  spellings.get(o.value).push(`${o.file}:${o.line}`);
}
for (const [canon, spellings] of byCanonical) {
  if (spellings.size > 1) {
    // 0x vs bare for EVM tx hashes is conventional in this repo; only flag
    // when the hex case itself differs.
    const hexForms = new Set([...spellings.keys()].map((s) => s.replace(/^0x/, "")));
    if (hexForms.size > 1)
      warnings.push(
        `same value spelled differently: ${[...spellings].map(([s, at]) => `${s} (${at.join(", ")})`).join(" vs ")}`
      );
  }
}

// Near-duplicates: distinct values within Hamming distance <=3 of each other
// are almost certainly a typo'd copy of the same hash/ID.
function hamming(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 3) return d;
  return d;
}
for (const kind of ["hash64", "stellar-id", "evm-address"]) {
  const values = [...new Set(occurrences.filter((o) => o.kind === kind).map((o) => o.value.toLowerCase().replace(/^0x/, "")))];
  for (let i = 0; i < values.length; i++)
    for (let j = i + 1; j < values.length; j++)
      if (values[i].length === values[j].length && hamming(values[i], values[j]) <= 3)
        errors.push(`near-duplicate ${kind} (possible typo): ${values[i]} vs ${values[j]}`);
}

// INFO: IDs/hashes mentioned in prose but absent from deployments.json.
const inDeployments = new Set(
  occurrences.filter((o) => o.file === "deployments.json").map((o) => o.value.toLowerCase().replace(/^0x/, ""))
);
const proseOnly = new Map();
for (const o of occurrences) {
  if (o.file === "deployments.json" || o.kind === "url") continue;
  const canon = o.value.toLowerCase().replace(/^0x/, "");
  if (!inDeployments.has(canon)) {
    if (!proseOnly.has(o.value)) proseOnly.set(o.value, []);
    proseOnly.get(o.value).push(`${o.file}:${o.line}`);
  }
}
for (const [value, at] of proseOnly) infos.push(`not in deployments.json: ${value} (${[...new Set(at)].join(", ")})`);


// Matrix vs audit-extras consistency: rail rows must match extras hashes/counts.
{
  const readme = fs.readFileSync(path.join(ROOT, "docs/EVIDENCE.md"), "utf8");
  const details = fs.readFileSync(path.join(ROOT, "docs/MESSAGING_RAILS.md"), "utf8");
  const extras = (details.split("## Audit-trail extras")[1] || "").split("\n## ")[0];
  for (const name of ["axelar send","axelar approve","axelar execute","layerzero send","layerzero deliver"]) {
    const row = readme.split("\n").find(l => l.startsWith(`| ${name} |`));
    const hash = row && (row.match(/tx\/(0x[0-9a-f]{64}|[0-9a-f]{64})/) || [])[1];
    if (!hash) errors.push(`matrix row missing hash: ${name}`);
    else if (!extras.includes(hash)) errors.push(`matrix/extras mismatch ${name}: ${hash} not in audit extras`);
  }
  const dep = JSON.parse(fs.readFileSync(path.join(ROOT, "deployments.json"), "utf8"));
  for (const c of [`executedCount=${dep.axelar?.executedCount}`, `receivedCount=${dep.layerzero?.arbSepolia?.receivedCount}`])
    if (((readme + details).match(new RegExp(c, "g")) || []).length < 2) errors.push(`count ${c} not consistent in matrix and extras`);
}

const counts = {};
for (const o of occurrences) counts[o.kind] = (counts[o.kind] || 0) + 1;
console.log(`checked ${FILES.length} files: ${FILES.join(", ")}`);
console.log(`extracted: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}`);
for (const e of errors) console.log(`ERROR   ${e}`);
for (const w of warnings) console.log(`WARNING ${w}`);
for (const i of infos) console.log(`INFO    ${i}`);
console.log(`\n${errors.length} errors, ${warnings.length} warnings, ${infos.length} info`);
process.exit(errors.length ? 1 : 0);
