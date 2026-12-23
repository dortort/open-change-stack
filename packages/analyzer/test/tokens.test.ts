import { describe, expect, test } from "vitest";
import type { GrammarId } from "../src/ast/languages.ts";
import { leafTokens } from "../src/ast/tokens.ts";
import { parseRoot } from "./helpers.ts";

async function tok(grammar: GrammarId, src: string): Promise<string[]> {
  const root = await parseRoot(grammar, src);
  return leafTokens(grammar, root, 1, src.split("\n").length);
}

describe("leafTokens interpolation handling", () => {
  test("expressions inside interpolations are tokenized, not collapsed into STR", async () => {
    const ts1 = await tok("typescript", "const x = `a ${a + b} c`;");
    const ts2 = await tok("typescript", "const x = `a ${c * d} c`;");
    expect(ts1).not.toEqual(ts2);
    expect(ts1).toContain("STR");
    expect(ts1).toContain("+");

    const py1 = await tok("python", 'x = f"a {a + b} c"');
    const py2 = await tok("python", 'x = f"a {c * d} c"');
    expect(py1).not.toEqual(py2);

    const rb1 = await tok("ruby", 'x = "a #{a + b} c"');
    const rb2 = await tok("ruby", 'x = "a #{c * d} c"');
    expect(rb1).not.toEqual(rb2);
  });

  test("a plain string still collapses to a single STR", async () => {
    const tokens = await tok("typescript", 'const x = "hello world and more text";');
    expect(tokens.filter((t) => t === "STR")).toHaveLength(1);
    expect(tokens).not.toContain("hello");
  });
});
