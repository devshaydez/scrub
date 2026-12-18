// Compile contracts/*.sol with solc-js (no Hardhat).
// CLI:  node scripts/compile.mjs        -> writes build/<Contract>.json
// Also exports compileAll() for tests and the deploy script.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import solc from "solc";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contractsDir = join(root, "contracts");

export function compileAll() {
  const files = readdirSync(contractsDir).filter((f) => f.endsWith(".sol"));
  const sources = {};
  for (const file of files) {
    sources[file] = { content: readFileSync(join(contractsDir, file), "utf8") };
  }

  const input = {
    language: "Solidity",
    sources,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };

  const output = JSON.parse(
    solc.compile(JSON.stringify(input), {
      import: (path) => {
        // Imports are relative to contracts/ (e.g. "./IPositionVerifier.sol").
        const name = path.replace(/^\.\//, "");
        try {
          return { contents: readFileSync(join(contractsDir, name), "utf8") };
        } catch {
          return { error: `File not found: ${path}` };
        }
      },
    }),
  );

  const errors = (output.errors ?? []).filter((e) => e.severity === "error");
  const warnings = (output.errors ?? []).filter((e) => e.severity !== "error");
  for (const w of warnings) console.warn(w.formattedMessage ?? w.message);
  if (errors.length > 0) {
    for (const e of errors) console.error(e.formattedMessage ?? e.message);
    throw new Error(`solc failed with ${errors.length} error(s)`);
  }

  const artifacts = {};
  for (const [file, contracts] of Object.entries(output.contracts ?? {})) {
    for (const [name, compiled] of Object.entries(contracts)) {
      artifacts[name] = {
        contractName: name,
        sourceFile: file,
        abi: compiled.abi,
        bytecode: "0x" + compiled.evm.bytecode.object,
      };
    }
  }
  return artifacts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const artifacts = compileAll();
  const buildDir = join(root, "build");
  mkdirSync(buildDir, { recursive: true });
  for (const [name, artifact] of Object.entries(artifacts)) {
    writeFileSync(join(buildDir, `${name}.json`), JSON.stringify(artifact, null, 2));
    const size = (artifact.bytecode.length - 2) / 2;
    console.log(`compiled ${name} (${artifact.sourceFile}) bytecode ${size} bytes -> build/${name}.json`);
  }
  console.log(`solc version: ${solc.version()}`);
  console.log("compile: OK");
}
