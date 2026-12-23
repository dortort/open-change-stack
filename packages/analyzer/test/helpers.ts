import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Node } from "web-tree-sitter";
import type { GrammarId } from "../src/ast/languages.ts";
import { createTreeSitterRuntime, type TreeSitterRuntime } from "../src/ast/tree-sitter.ts";

export const GRAMMARS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "grammars");

let runtimePromise: Promise<TreeSitterRuntime> | null = null;

export function sharedRuntime(): Promise<TreeSitterRuntime> {
  if (runtimePromise === null) runtimePromise = createTreeSitterRuntime(GRAMMARS_DIR);
  return runtimePromise;
}

export async function parseRoot(grammar: GrammarId, source: string): Promise<Node> {
  const runtime = await sharedRuntime();
  const handle = await runtime.parse(grammar, source);
  if (handle === null) throw new Error(`failed to parse ${grammar}`);
  return handle.root;
}
