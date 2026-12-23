import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseUnifiedDiff } from "@open-changestack/schema";
import { describe, expect, test } from "vitest";
import type { Node } from "web-tree-sitter";
import { grammarForPath } from "../src/ast/languages.ts";
import { detectMoves, lcsLength, type MoveCandidate, moveCandidates } from "../src/ast/move-detector.ts";
import { leafTokens } from "../src/ast/tokens.ts";
import { LCS_SIM_MIN } from "../src/constants.ts";
import { sharedRuntime } from "./helpers.ts";

const MOVES_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "moves");

interface Expected {
  expectMove: boolean;
  fromFile?: string;
  toFile?: string;
}

function gitDiff(caseDir: string): string {
  try {
    return execFileSync("git", ["diff", "--no-index", "--no-color", "--no-ext-diff", "before", "after"], {
      cwd: caseDir,
      encoding: "utf8",
      maxBuffer: 1 << 24,
    });
  } catch (err) {
    const stdout = (err as { stdout?: string }).stdout;
    if (typeof stdout === "string") return stdout;
    throw err;
  }
}

async function rootFor(
  caseDir: string,
  gitPath: string,
  side: "del" | "add",
  cache: Map<string, Node | null>,
): Promise<Node | null> {
  const rel = side === "del" ? gitPath.replace(/^after\//, "before/") : gitPath;
  const abs = join(caseDir, rel);
  const cached = cache.get(abs);
  if (cached !== undefined) return cached;
  let root: Node | null = null;
  const grammar = grammarForPath(abs);
  if (grammar !== null) {
    try {
      const source = await readFile(abs, "utf8");
      const runtime = await sharedRuntime();
      const handle = await runtime.parse(grammar, source);
      root = handle?.root ?? null;
    } catch {
      root = null;
    }
  }
  cache.set(abs, root);
  return root;
}

async function runCase(
  caseDir: string,
): Promise<{ candidates: MoveCandidate[]; moves: ReturnType<typeof detectMoves> }> {
  const diff = await parseUnifiedDiff(gitDiff(caseDir), { isLinguistGenerated: () => false });
  const cache = new Map<string, Node | null>();
  const tokensFor = async (c: Omit<MoveCandidate, "tokens">): Promise<string[] | null> => {
    const grammar = grammarForPath(c.path);
    if (grammar === null) return null;
    const root = await rootFor(caseDir, c.path, c.side, cache);
    if (root === null) return null;
    return leafTokens(grammar, root, c.startLine, c.endLine);
  };
  const candidates = await moveCandidates(diff.files, tokensFor);
  return { candidates, moves: detectMoves(candidates) };
}

describe("T2: move-detector benchmark over real diffs", () => {
  test("recall >= 0.90, no accepted pair below 0.85, near-miss cases produce no move", async () => {
    const caseDirs = (await readdir(MOVES_DIR, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => join(MOVES_DIR, d.name))
      .sort();
    expect(caseDirs.length).toBeGreaterThanOrEqual(6);

    const rawSimilarity = (candidates: MoveCandidate[], move: ReturnType<typeof detectMoves>[number]): number => {
      const del = candidates.find(
        (c) => c.side === "del" && c.path === move.from.file && c.startLine === move.from.start_line,
      );
      const add = candidates.find(
        (c) => c.side === "add" && c.path === move.to.file && c.startLine === move.to.start_line,
      );
      if (del === undefined || add === undefined) throw new Error(`no candidates for move ${move.id}`);
      return (2 * lcsLength(del.tokens, add.tokens)) / (del.tokens.length + add.tokens.length);
    };

    let positives = 0;
    let recalled = 0;
    for (const dir of caseDirs) {
      const expected = JSON.parse(await readFile(join(dir, "expected.json"), "utf8")) as Expected;
      const { candidates, moves } = await runCase(dir);
      expect(candidates.length, `real moveCandidates must extract runs for ${dir}`).toBeGreaterThanOrEqual(2);
      for (const move of moves) {
        expect(
          rawSimilarity(candidates, move),
          `accepted move ${move.id} in ${dir} below the LCS gate`,
        ).toBeGreaterThanOrEqual(LCS_SIM_MIN);
      }
      if (expected.expectMove) {
        positives += 1;
        const matched = moves.some((m) => m.from.file === expected.fromFile && m.to.file === expected.toFile);
        if (matched) recalled += 1;
      } else {
        expect(moves, `near-miss case ${dir} should produce no move`).toHaveLength(0);
      }
    }
    expect(positives).toBeGreaterThanOrEqual(4);
    expect(recalled / positives).toBeGreaterThanOrEqual(0.9);
  });
});
