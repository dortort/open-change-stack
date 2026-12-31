import { describe, expect, test } from "vitest";
import { MAP_BATCH_MAX_HUNKS, MAP_BATCH_MAX_TOKENS } from "../src/constants.ts";
import { planBatches } from "../src/llm/budget.ts";
import type { PromptHunk } from "../src/llm/prompt.ts";

function hunk(index: number, tokens: number, dir = "src/a"): PromptHunk {
  const id = `h_${index.toString(16).padStart(12, "0")}`;
  const path = `${dir}/f${index}.ts`;
  return {
    hunk: { id, path, coords: { path, oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 } } as PromptHunk["hunk"],
    status: "modified",
    oldPath: null,
    symbols: [],
    moveIds: [],
    bodyLines: [],
    tokens,
  };
}

describe("planBatches", () => {
  test("a batch never exceeds MAP_BATCH_MAX_HUNKS hunks", () => {
    const hunks = Array.from({ length: 250 }, (_, i) => hunk(i + 1, 10));
    const batches = planBatches(hunks, [], MAP_BATCH_MAX_TOKENS, MAP_BATCH_MAX_HUNKS);
    expect(batches.length).toBeGreaterThanOrEqual(3);
    for (const batch of batches) expect(batch.hunkIds.length).toBeLessThanOrEqual(MAP_BATCH_MAX_HUNKS);
    const total = batches.reduce((n, b) => n + b.hunkIds.length, 0);
    expect(total).toBe(250);
  });

  test("the 15k token rule still applies", () => {
    const hunks = Array.from({ length: 20 }, (_, i) => hunk(i + 1, 5000, `src/dir${i % 4}`));
    const batches = planBatches(hunks, [], MAP_BATCH_MAX_TOKENS, MAP_BATCH_MAX_HUNKS);
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) expect(batch.tokens).toBeLessThanOrEqual(MAP_BATCH_MAX_TOKENS);
  });

  test("a single over-budget hunk is still emitted in its own batch", () => {
    const batches = planBatches([hunk(1, 30_000)], [], MAP_BATCH_MAX_TOKENS, MAP_BATCH_MAX_HUNKS);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.hunkIds).toEqual(["h_000000000001"]);
  });
});
