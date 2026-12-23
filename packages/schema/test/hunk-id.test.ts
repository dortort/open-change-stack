import { describe, expect, it } from "vitest";
import { computeHunkId, HUNK_ID_RE, type HunkCoords } from "../src/index.ts";

const golden: Array<[HunkCoords, string]> = [
  [{ path: "src/limiter/store.ts", oldStart: 72, oldLines: 18, newStart: 72, newLines: 31 }, "h_a21f1c2fb36c"],
  [{ path: "src/limiter/store.ts", oldStart: 0, oldLines: 0, newStart: 1, newLines: 12 }, "h_7509abd638a7"],
  [{ path: "docs/café menu.md", oldStart: 3, oldLines: 1, newStart: 3, newLines: 2 }, "h_eaa14680a582"],
];

describe("computeHunkId", () => {
  for (const [coords, expected] of golden) {
    it(`T1: reproduces golden id ${expected}`, async () => {
      expect(await computeHunkId(coords)).toBe(expected);
    });
  }

  it("always produces an id that matches HUNK_ID_RE", async () => {
    const id = await computeHunkId({ path: "x", oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 });
    expect(HUNK_ID_RE.test(id)).toBe(true);
    expect(id).toHaveLength(14);
  });
});

describe("HUNK_ID_RE", () => {
  it("accepts a well-formed lowercase 12-hex id", () => {
    expect(HUNK_ID_RE.test("h_0123456789ab")).toBe(true);
  });

  it("rejects malformed ids", () => {
    expect(HUNK_ID_RE.test("h_ABCDEF123456")).toBe(false);
    expect(HUNK_ID_RE.test("h_123")).toBe(false);
    expect(HUNK_ID_RE.test("")).toBe(false);
    expect(HUNK_ID_RE.test("H_0123456789ab")).toBe(false);
    expect(HUNK_ID_RE.test("h_0123456789abc")).toBe(false);
  });
});
