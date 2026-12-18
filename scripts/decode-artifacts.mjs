#!/usr/bin/env node
// Decode base64-encoded binary artifacts back to their original paths and
// verify each one against scripts/artifacts.sha256.
//
// Why: the circuit proving artifacts (zkey + witness wasm) matching the
// deployed verification keys, and the design PDF, are binary. They are
// stored in this repo as <path>.b64 text so the full tree can be transported
// as text. Run this once after cloning, before anything else:
//
//   node scripts/decode-artifacts.mjs
//
// No dependencies. Exits non-zero if any hash does not match.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'artifacts.sha256');

const entries = readFileSync(manifestPath, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const [sha256, path] = line.split(/\s+/);
    return { sha256, path };
  });

let failed = false;
for (const { sha256, path } of entries) {
  const encodedPath = join(root, `${path}.b64`);
  if (!existsSync(encodedPath)) {
    console.error(`MISSING ${path}.b64`);
    failed = true;
    continue;
  }
  const data = Buffer.from(readFileSync(encodedPath, 'utf8').replace(/\s+/g, ''), 'base64');
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== sha256) {
    console.error(`HASH MISMATCH ${path}: expected ${sha256}, got ${actual}`);
    failed = true;
    continue;
  }
  const outPath = join(root, path);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, data);
  console.log(`decoded ${path} (${data.length} bytes, sha256 verified)`);
}

if (failed) {
  console.error('artifact decode failed');
  process.exit(1);
}
console.log(`all ${entries.length} artifacts decoded and verified`);
