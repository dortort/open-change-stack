import type { FileStatus, ParsedHunk } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { fileGaps, type GapSegment } from "../src/shared/context-gaps.ts";

function hunk(id: string, newStart: number, newLines: number, oldStart: number, oldLines: number): ParsedHunk {
  return { id, coords: { path: "f", newStart, newLines, oldStart, oldLines } } as unknown as ParsedHunk;
}

function file(status: FileStatus, isBinary: boolean, hunks: ParsedHunk[]) {
  return { status, isBinary, hunks };
}

function segmentsFor(gaps: ReturnType<typeof fileGaps>, position: "before" | "after", anchor: string): GapSegment[] {
  return gaps.find((g) => g.position === position && g.anchorHunkId === anchor)?.segments ?? [];
}

describe("fileGaps", () => {
  it("emits an unchanged run between two shown hunks", () => {
    const h1 = hunk("a", 10, 5, 10, 5);
    const h2 = hunk("b", 30, 5, 30, 5);
    const gaps = fileGaps(file("modified", false, [h1, h2]), ["a", "b"]);
    expect(segmentsFor(gaps, "before", "b")).toEqual([{ kind: "unchanged", newStart: 15, newEnd: 29, oldStart: 15 }]);
  });

  it("gives unchanged, hunk, unchanged for an unshown hunk between two shown ones", () => {
    const h1 = hunk("a", 10, 5, 10, 5);
    const u = hunk("u", 20, 3, 20, 3);
    const h2 = hunk("b", 30, 5, 30, 5);
    const gaps = fileGaps(file("modified", false, [h1, u, h2]), ["a", "b"]);
    expect(segmentsFor(gaps, "before", "b")).toEqual([
      { kind: "unchanged", newStart: 15, newEnd: 19, oldStart: 15 },
      { kind: "hunk", hunkId: "u" },
      { kind: "unchanged", newStart: 23, newEnd: 29, oldStart: 23 },
    ]);
  });

  it("emits a top-of-file before gap and an unbounded EOF after gap", () => {
    const h1 = hunk("a", 10, 5, 10, 5);
    const gaps = fileGaps(file("modified", false, [h1]), ["a"]);
    expect(segmentsFor(gaps, "before", "a")).toEqual([{ kind: "unchanged", newStart: 1, newEnd: 9, oldStart: 1 }]);
    expect(segmentsFor(gaps, "after", "a")).toEqual([{ kind: "unchanged", newStart: 15, newEnd: null, oldStart: 15 }]);
  });

  it("offsets old line numbers after an insertion-heavy hunk", () => {
    const h1 = hunk("a", 5, 10, 5, 2);
    const h2 = hunk("b", 30, 2, 22, 2);
    const gaps = fileGaps(file("modified", false, [h1, h2]), ["a", "b"]);
    expect(segmentsFor(gaps, "before", "b")).toEqual([{ kind: "unchanged", newStart: 15, newEnd: 29, oldStart: 7 }]);
  });

  it("gives no unchanged segments for added, deleted or binary files", () => {
    const added = fileGaps(file("added", false, [hunk("a", 1, 4, 0, 0)]), ["a"]);
    const deleted = fileGaps(file("deleted", false, [hunk("d", 0, 0, 1, 4)]), ["d"]);
    const binary = fileGaps(file("modified", true, [hunk("x", 10, 5, 10, 5)]), ["x"]);
    for (const gaps of [added, deleted, binary]) {
      for (const g of gaps) {
        expect(g.segments.some((s) => s.kind === "unchanged")).toBe(false);
      }
    }
  });

  it("gives no before gap for a hunk at line 1", () => {
    const h1 = hunk("a", 1, 5, 1, 5);
    const gaps = fileGaps(file("modified", false, [h1]), ["a"]);
    expect(gaps.some((g) => g.position === "before")).toBe(false);
  });
});
