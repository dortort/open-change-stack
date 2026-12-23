import { type ParsedHunk, parseUnifiedDiff } from "@open-changestack/schema";
import { describe, expect, test } from "vitest";
import { modifiedSymbols, type SymbolSpan } from "../src/ast/symbols.ts";

async function hunkOf(diff: string): Promise<ParsedHunk> {
  const parsed = await parseUnifiedDiff(diff);
  const first = parsed.files[0]?.hunks[0];
  if (first === undefined) throw new Error("no hunk parsed");
  return first;
}

const DIFF = `diff --git a/x.ts b/x.ts
--- a/x.ts
+++ b/x.ts
@@ -5,4 +5,5 @@ class C
   value = 1;
   foo() {
-    return this.value;
+    return this.value + 1;
+    // note
   }
`;

const base: SymbolSpan[] = [
  { name: "C", kind: "class", startLine: 1, endLine: 20, exported: true },
  { name: "value", kind: "field", startLine: 5, endLine: 5, exported: false },
  { name: "foo", kind: "method", startLine: 6, endLine: 9, exported: false },
];
const head: SymbolSpan[] = [
  { name: "C", kind: "class", startLine: 1, endLine: 21, exported: true },
  { name: "value", kind: "field", startLine: 5, endLine: 5, exported: false },
  { name: "foo", kind: "method", startLine: 6, endLine: 10, exported: false },
];

describe("modifiedSymbols", () => {
  test("counts only changed lines; context-only symbols are not modified", async () => {
    const hunk = await hunkOf(DIFF);
    const result = modifiedSymbols(hunk, base, head);
    const names = result.map((r) => r.name);
    expect(names).toContain("C");
    expect(names).toContain("foo");
    expect(names).not.toContain("value");
  });

  test("result is sorted by name and deduped with exported OR", async () => {
    const hunk = await hunkOf(DIFF);
    const result = modifiedSymbols(hunk, base, head);
    const names = result.map((r) => r.name);
    expect(names).toEqual([...names].sort());
    expect(result.find((r) => r.name === "C")?.exported).toBe(true);
  });

  test("a side with no changed lines contributes nothing", async () => {
    const addOnly = `diff --git a/y.ts b/y.ts
--- a/y.ts
+++ b/y.ts
@@ -3,0 +4,2 @@ class D
+  added() {}
+  more() {}
`;
    const hunk = await hunkOf(addOnly);
    const baseSpans: SymbolSpan[] = [
      { name: "ShouldNotAppear", kind: "function", startLine: 3, endLine: 3, exported: true },
    ];
    const headSpans: SymbolSpan[] = [{ name: "D", kind: "class", startLine: 1, endLine: 10, exported: true }];
    const result = modifiedSymbols(hunk, baseSpans, headSpans);
    expect(result.map((r) => r.name)).toEqual(["D"]);
  });
});
