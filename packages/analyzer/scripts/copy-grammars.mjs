import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const grammarsDir = join(here, "..", "grammars");

const GRAMMAR_PACKAGE_FILES = [
  ["tree-sitter-typescript", "tree-sitter-typescript.wasm"],
  ["tree-sitter-typescript", "tree-sitter-tsx.wasm"],
  ["tree-sitter-javascript", "tree-sitter-javascript.wasm"],
  ["tree-sitter-python", "tree-sitter-python.wasm"],
  ["tree-sitter-go", "tree-sitter-go.wasm"],
  ["tree-sitter-rust", "tree-sitter-rust.wasm"],
  ["tree-sitter-java", "tree-sitter-java.wasm"],
  ["tree-sitter-c-sharp", "tree-sitter-c_sharp.wasm"],
  ["tree-sitter-ruby", "tree-sitter-ruby.wasm"],
];

await mkdir(grammarsDir, { recursive: true });

const runtimeWasm = require.resolve("web-tree-sitter/web-tree-sitter.wasm");
await copyFile(runtimeWasm, join(grammarsDir, "web-tree-sitter.wasm"));

for (const [pkg, file] of GRAMMAR_PACKAGE_FILES) {
  const pkgDir = dirname(require.resolve(`${pkg}/package.json`));
  await copyFile(join(pkgDir, file), join(grammarsDir, file));
}

console.log(`copied ${GRAMMAR_PACKAGE_FILES.length + 1} wasm files to ${grammarsDir}`);
