import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SemanticMove } from "@open-changestack/schema";
import { describe, expect, test } from "vitest";
import { grammarForPath } from "../src/ast/languages.ts";
import { detectMoves, type MoveCandidate } from "../src/ast/move-detector.ts";
import { leafTokens } from "../src/ast/tokens.ts";
import { parseRoot } from "./helpers.ts";

const MOVES_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "moves");

interface Expected {
  expectMove: boolean;
}

async function tokensForFile(path: string): Promise<string[]> {
  const grammar = grammarForPath(path);
  if (grammar === null) throw new Error(`no grammar for ${path}`);
  const source = await readFile(path, "utf8");
  const root = await parseRoot(grammar, source);
  const lineCount = source.split("\n").length;
  return leafTokens(grammar, root, 1, lineCount);
}

async function runCase(dir: string): Promise<{ moves: SemanticMove[]; expected: Expected }> {
  const entries = await readdir(dir);
  const beforeName = entries.find((e) => e.startsWith("before."));
  const afterName = entries.find((e) => e.startsWith("after."));
  if (beforeName === undefined || afterName === undefined) throw new Error(`missing before/after in ${dir}`);
  const expected = JSON.parse(await readFile(join(dir, "expected.json"), "utf8")) as Expected;
  const delTokens = await tokensForFile(join(dir, beforeName));
  const addTokens = await tokensForFile(join(dir, afterName));
  const del: MoveCandidate = {
    side: "del",
    path: beforeName,
    startLine: 1,
    endLine: delTokens.length,
    hunkId: "h_0000000000a1",
    tokens: delTokens,
    nonTriviaLines: 10,
  };
  const add: MoveCandidate = {
    side: "add",
    path: afterName,
    startLine: 1,
    endLine: addTokens.length,
    hunkId: "h_0000000000a2",
    tokens: addTokens,
    nonTriviaLines: 10,
  };
  return { moves: detectMoves([del, add]), expected };
}

describe("T2: move-detector benchmark corpus", () => {
  test("recall >= 0.90 over positive cases, near-miss cases produce no move, no pair below 0.85", async () => {
    const caseDirs = (await readdir(MOVES_DIR, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => join(MOVES_DIR, d.name))
      .sort();
    expect(caseDirs.length).toBeGreaterThanOrEqual(6);

    let positives = 0;
    let recalled = 0;
    for (const dir of caseDirs) {
      const { moves, expected } = await runCase(dir);
      for (const move of moves) expect(move.similarity).toBeGreaterThanOrEqual(0.85);
      if (expected.expectMove) {
        positives += 1;
        if (moves.length >= 1) recalled += 1;
      } else {
        expect(moves, `near-miss case ${dir} should produce no move`).toHaveLength(0);
      }
    }
    expect(positives).toBeGreaterThanOrEqual(4);
    expect(recalled / positives).toBeGreaterThanOrEqual(0.9);
  });
});
