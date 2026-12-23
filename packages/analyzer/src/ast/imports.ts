import type { Node } from "web-tree-sitter";
import type { GrammarId } from "./languages.ts";

function stripQuotes(raw: string): string {
  if (raw.length >= 2) {
    const first = raw[0];
    const last = raw[raw.length - 1];
    if ((first === '"' || first === "'" || first === "`") && last === first) {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

function sourceText(node: Node): string | null {
  const source = node.childForFieldName("source");
  if (source === null) return null;
  return stripQuotes(source.text);
}

function collectTsImports(root: Node): string[] {
  const out: string[] = [];
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    if (node.type === "import_statement" || node.type === "export_statement") {
      const spec = sourceText(node);
      if (spec?.startsWith(".")) out.push(spec);
    } else if (node.type === "call_expression") {
      const fn = node.childForFieldName("function");
      if (fn !== null && fn.text === "require") {
        const args = node.childForFieldName("arguments");
        const first = args?.namedChild(0) ?? null;
        if (first !== null && (first.type === "string" || first.type.includes("string"))) {
          const spec = stripQuotes(first.text);
          if (spec.startsWith(".")) out.push(spec);
        }
      }
    }
    for (const child of node.children) {
      if (child !== null) stack.push(child);
    }
  }
  return out;
}

function pythonRelativeSpec(node: Node): string | null {
  const module = node.childForFieldName("module_name") ?? node.namedChild(0);
  if (module === null || module.type !== "relative_import") return null;
  let levels = 0;
  let dotted: string | null = null;
  for (const child of module.children) {
    if (child === null) continue;
    if (child.type === "import_prefix") levels = child.text.length;
    else if (child.type === "dotted_name") dotted = child.text.replaceAll(".", "/");
  }
  if (levels === 0) return null;
  const prefix = levels === 1 ? "./" : "../".repeat(levels - 1);
  return dotted === null ? prefix : prefix + dotted;
}

function collectPythonImports(root: Node): string[] {
  const out: string[] = [];
  for (const child of root.namedChildren) {
    if (child !== null && child.type === "import_from_statement") {
      const spec = pythonRelativeSpec(child);
      if (spec !== null) out.push(spec);
    }
  }
  return out;
}

function collectRubyImports(root: Node): string[] {
  const out: string[] = [];
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    if (node.type === "call") {
      const method = node.childForFieldName("method");
      if (method !== null && method.text === "require_relative") {
        const args = node.childForFieldName("arguments");
        const first = args?.namedChild(0) ?? null;
        if (first !== null && first.type === "string") {
          const content = first.namedChild(0);
          const value = content !== null ? content.text : stripQuotes(first.text);
          out.push(value.startsWith(".") ? value : `./${value}`);
        }
      }
    }
    for (const child of node.children) {
      if (child !== null) stack.push(child);
    }
  }
  return out;
}

export function extractRelativeImports(grammar: GrammarId, root: Node): string[] {
  switch (grammar) {
    case "typescript":
    case "tsx":
    case "javascript":
      return collectTsImports(root);
    case "python":
      return collectPythonImports(root);
    case "ruby":
      return collectRubyImports(root);
    default:
      return [];
  }
}

const TS_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const TS_INDEX = ["/index.ts", "/index.tsx", "/index.js", "/index.jsx"];
const PY_SUFFIXES = [".py", "/__init__.py"];
const RB_SUFFIXES = [".rb"];

function normalizeJoin(fromDir: string, spec: string): string {
  const segments = fromDir === "" ? [] : fromDir.split("/");
  for (const part of spec.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") segments.pop();
    else segments.push(part);
  }
  return segments.join("/");
}

export function resolveImport(fromPath: string, spec: string, changedPaths: ReadonlySet<string>): string | null {
  const slash = fromPath.lastIndexOf("/");
  const fromDir = slash === -1 ? "" : fromPath.slice(0, slash);
  const base = normalizeJoin(fromDir, spec);
  const candidates = [base];
  for (const ext of TS_EXTENSIONS) candidates.push(base + ext);
  for (const idx of TS_INDEX) candidates.push(base + idx);
  for (const suffix of PY_SUFFIXES) candidates.push(base + suffix);
  for (const suffix of RB_SUFFIXES) candidates.push(base + suffix);
  for (const candidate of candidates) {
    if (changedPaths.has(candidate)) return candidate;
  }
  return null;
}
