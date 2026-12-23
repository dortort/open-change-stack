export type GrammarId = "typescript" | "tsx" | "javascript" | "python" | "go" | "rust" | "java" | "c_sharp" | "ruby";

export const GRAMMAR_FILES: Record<GrammarId, string> = {
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  javascript: "tree-sitter-javascript.wasm",
  python: "tree-sitter-python.wasm",
  go: "tree-sitter-go.wasm",
  rust: "tree-sitter-rust.wasm",
  java: "tree-sitter-java.wasm",
  c_sharp: "tree-sitter-c_sharp.wasm",
  ruby: "tree-sitter-ruby.wasm",
};

const EXTENSION_GRAMMARS: Record<string, GrammarId> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  cs: "c_sharp",
  rb: "ruby",
};

export function grammarForPath(path: string): GrammarId | null {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  if (dot === -1) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  return EXTENSION_GRAMMARS[ext] ?? null;
}
