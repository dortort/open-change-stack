import { describe, expect, it } from "vitest";
import { draftToThread } from "../src/shared/review-mapping.ts";
import type { Draft } from "../src/shared/storage-keys.ts";

function draft(overrides: Partial<Draft>): Draft {
  return {
    id: "d1",
    hunkId: "h_000000000000",
    layerId: "layer-1",
    path: "src/a.ts",
    side: "RIGHT",
    startLine: 10,
    endLine: 10,
    body: "  looks good  ",
    suggestion: null,
    findingId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("draftToThread", () => {
  it("trims the body and uses endLine for a single-line draft", () => {
    const thread = draftToThread(draft({}));
    expect(thread).toEqual({ path: "src/a.ts", body: "looks good", line: 10, side: "RIGHT" });
  });

  it("adds startLine and startSide for a multi-line draft", () => {
    const thread = draftToThread(draft({ startLine: 8, endLine: 12 }));
    expect(thread).toEqual({
      path: "src/a.ts",
      body: "looks good",
      line: 12,
      side: "RIGHT",
      startLine: 8,
      startSide: "RIGHT",
    });
  });

  it("appends a suggestion fence only on the RIGHT side", () => {
    const thread = draftToThread(draft({ suggestion: "const x = 1;" }));
    expect(thread.body).toBe("looks good\n\n```suggestion\nconst x = 1;\n```");
  });

  it("drops the suggestion on the LEFT side", () => {
    const thread = draftToThread(draft({ side: "LEFT", suggestion: "const x = 1;" }));
    expect(thread.body).toBe("looks good");
    expect(thread.side).toBe("LEFT");
  });
});
