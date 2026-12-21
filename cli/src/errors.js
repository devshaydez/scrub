// Plain-English error registry: single source is ../../errors.json,
// generated from ScrubError in contracts/common/src/lib.rs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function loadErrorRegistry(path = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'errors.json')) {
  return JSON.parse(readFileSync(path, 'utf8')).errors;
}
export function explainError(code, errors = loadErrorRegistry()) {
  return errors.find((e) => e.code === Number(code)) || null;
}
