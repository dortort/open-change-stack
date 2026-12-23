import type { Node } from "web-tree-sitter";
import type { GrammarId } from "./languages.ts";

const STRING_TYPE_RE = /(string|char|rune|heredoc)/;
const NUMBER_TYPE_RE = /(^|_)(integer|int_literal|float|number|numeric|decimal|real_literal|imaginary)/;
const INTERPOLATION_TYPES = new Set(["template_substitution", "interpolation"]);

function isStringType(type: string): boolean {
  if (INTERPOLATION_TYPES.has(type)) return false;
  return STRING_TYPE_RE.test(type);
}

function isNumberType(type: string): boolean {
  return NUMBER_TYPE_RE.test(type);
}

function isComment(type: string): boolean {
  return type.includes("comment");
}

export function leafTokens(_grammar: GrammarId, root: Node, startLine: number, endLine: number): string[] {
  const out: string[] = [];
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    const type = node.type;
    const line = node.startPosition.row + 1;
    const inRange = line >= startLine && line <= endLine;

    if (isComment(type)) continue;
    if (isStringType(type)) {
      if (inRange) out.push("STR");
      for (let i = node.childCount - 1; i >= 0; i--) {
        const child = node.child(i);
        if (child !== null && INTERPOLATION_TYPES.has(child.type)) stack.push(child);
      }
      continue;
    }
    if (isNumberType(type)) {
      if (inRange) out.push("NUM");
      continue;
    }
    if (node.childCount === 0) {
      if (inRange && type.trim() !== "" && node.text.trim() !== "") out.push(node.text);
      continue;
    }
    for (let i = node.childCount - 1; i >= 0; i--) {
      const child = node.child(i);
      if (child !== null) stack.push(child);
    }
  }
  return out;
}
