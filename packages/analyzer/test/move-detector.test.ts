import { type ParsedDiffFile, parseUnifiedDiff } from "@open-changestack/schema";
import { describe, expect, test } from "vitest";
import { detectMoves, jaccard3, lcsLength, type MoveCandidate, moveCandidates } from "../src/ast/move-detector.ts";
import { leafTokens } from "../src/ast/tokens.ts";
import { JACCARD_MIN, LCS_SIM_MIN } from "../src/constants.ts";
import { parseRoot } from "./helpers.ts";

function cand(side: "del" | "add", path: string, startLine: number, hunkId: string, tokens: string[]): MoveCandidate {
  return {
    side,
    path,
    startLine,
    endLine: startLine + tokens.length - 1,
    hunkId,
    tokens,
    nonTriviaLines: tokens.length,
  };
}

describe("jaccard3 and lcsLength", () => {
  test("jaccard3 of identical token runs is 1", () => {
    expect(jaccard3(["a", "b", "c", "d"], ["a", "b", "c", "d"])).toBe(1);
  });
  test("jaccard3 of disjoint runs is 0", () => {
    expect(jaccard3(["a", "b", "c"], ["x", "y", "z"])).toBe(0);
  });
  test("lcsLength computes longest common subsequence", () => {
    expect(lcsLength(["a", "b", "c", "d"], ["a", "c", "d"])).toBe(3);
    expect(lcsLength([], ["a"])).toBe(0);
  });
});

describe("detectMoves", () => {
  const tokensA = Array.from({ length: 20 }, (_, i) => `a${i}`);
  const tokensB = Array.from({ length: 20 }, (_, i) => `b${i}`);

  test("pairs identical runs one-to-one with zero token edits", () => {
    const moves = detectMoves([
      cand("del", "a.ts", 1, "h_000000000001", tokensA),
      cand("del", "b.ts", 1, "h_000000000002", tokensB),
      cand("add", "a2.ts", 1, "h_000000000003", tokensA),
      cand("add", "b2.ts", 1, "h_000000000004", tokensB),
    ]);
    expect(moves).toHaveLength(2);
    const byFrom = new Map(moves.map((m) => [m.from.file, m]));
    expect(byFrom.get("a.ts")?.to.file).toBe("a2.ts");
    expect(byFrom.get("a.ts")?.token_edits).toBe(0);
    expect(byFrom.get("a.ts")?.similarity).toBe(1);
    expect(moves.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  test("a single add is claimed by only one del (greedy, one-to-one)", () => {
    const near = [...tokensA.slice(0, 18), "a18x", "a19x"];
    const moves = detectMoves([
      cand("del", "exact.ts", 1, "h_000000000001", tokensA),
      cand("del", "near.ts", 1, "h_000000000002", near),
      cand("add", "target.ts", 1, "h_000000000003", tokensA),
    ]);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.from.file).toBe("exact.ts");
  });

  test("runs below 0.85 similarity produce no move", () => {
    const half = [...tokensA.slice(0, 10), ...tokensB.slice(0, 10)];
    const moves = detectMoves([
      cand("del", "x.ts", 1, "h_000000000001", tokensA),
      cand("add", "y.ts", 1, "h_000000000002", half),
    ]);
    expect(moves).toHaveLength(0);
  });

  test("a reordered block clears the Jaccard gate but is rejected at the 0.85 LCS gate", () => {
    const ordered = Array.from({ length: 20 }, (_, i) => `x${i}`);
    const reordered = [...ordered.slice(10), ...ordered.slice(0, 10)];
    expect(jaccard3(ordered, reordered)).toBeGreaterThanOrEqual(JACCARD_MIN);
    const rawSim = (2 * lcsLength(ordered, reordered)) / (ordered.length + reordered.length);
    expect(rawSim).toBeLessThan(LCS_SIM_MIN);
    const moves = detectMoves([
      cand("del", "x.ts", 1, "h_000000000001", ordered),
      cand("add", "y.ts", 1, "h_000000000002", reordered),
    ]);
    expect(moves).toHaveLength(0);
  });
});

describe("moveCandidates", () => {
  test("uses the rename source path as the del-side path and skips generated files", async () => {
    const diff = `diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml
--- a/pnpm-lock.yaml
+++ b/pnpm-lock.yaml
@@ -1,1 +1,1 @@
-lockfileVersion: 1
+lockfileVersion: 2
diff --git a/src/old.ts b/src/new.ts
rename from src/old.ts
rename to src/new.ts
--- a/src/old.ts
+++ b/src/new.ts
@@ -1,10 +1,10 @@
-const a0 = 0;
-const a1 = 1;
-const a2 = 2;
-const a3 = 3;
-const a4 = 4;
-const a5 = 5;
-const a6 = 6;
-const a7 = 7;
-const a8 = 8;
-const a9 = 9;
+const a0 = 0;
+const a1 = 1;
+const a2 = 2;
+const a3 = 3;
+const a4 = 4;
+const a5 = 5;
+const a6 = 6;
+const a7 = 7;
+const a8 = 8;
+const a9 = 9;
`;
    const parsed = await parseUnifiedDiff(diff, { isLinguistGenerated: () => false });
    const files = parsed.files as ParsedDiffFile[];
    const tokensFor = async (_c: Omit<MoveCandidate, "tokens">): Promise<string[] | null> =>
      Array.from({ length: 20 }, (_, i) => `t${i}`);
    const candidates = await moveCandidates(files, tokensFor);
    expect(candidates.every((c) => c.path !== "pnpm-lock.yaml")).toBe(true);
    const del = candidates.find((c) => c.side === "del");
    expect(del?.path).toBe("src/old.ts");
    const moves = detectMoves(candidates);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.from.file).toBe("src/old.ts");
    expect(moves[0]?.to.file).toBe("src/new.ts");
  });
});

describe("moves count interpolated-expression edits", () => {
  const BLOCK_A = `function render(user, items, total) {
  const header = \`Welcome \${user.name} to the store\`;
  const summary = \`You have \${items.length} items worth \${total}\`;
  const footer = \`Thank you \${user.name} for shopping again\`;
  return header + summary + footer;
}`;
  const BLOCK_B = BLOCK_A.replace("items.length", "items.size");

  test("two blocks differing only inside interpolations are not a zero-edit move", async () => {
    const delTokens = leafTokens("typescript", await parseRoot("typescript", BLOCK_A), 1, 20);
    const addTokens = leafTokens("typescript", await parseRoot("typescript", BLOCK_B), 1, 20);
    expect(delTokens.length).toBeGreaterThanOrEqual(40);
    expect(delTokens).not.toEqual(addTokens);
    const moves = detectMoves([
      cand("del", "a.ts", 1, "h_000000000001", delTokens),
      cand("add", "b.ts", 1, "h_000000000002", addTokens),
    ]);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.token_edits).toBeGreaterThan(0);
  });
});
