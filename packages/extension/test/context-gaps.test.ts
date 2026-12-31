import { type FileStatus, type ParsedHunk, parseUnifiedDiff } from "@open-changestack/schema";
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

describe("fileGaps with real-parser zero-length new ranges", () => {
  async function parseFile(
    diff: string,
  ): Promise<{ status: FileStatus; isBinary: boolean; hunks: readonly ParsedHunk[] }> {
    const parsed = await parseUnifiedDiff(diff);
    const file = parsed.files[0];
    if (!file) throw new Error("no file parsed");
    return { status: file.status, isBinary: file.isBinary, hunks: file.hunks };
  }

  it("maps a top-of-file deletion (@@ -1 +0,0 @@): after-gap starts at new 1 / old 2", async () => {
    const diff = [
      "diff --git a/top.ts b/top.ts",
      "index 1111111..2222222 100644",
      "--- a/top.ts",
      "+++ b/top.ts",
      "@@ -1 +0,0 @@",
      "-removed first line",
      "",
    ].join("\n");
    const f = await parseFile(diff);
    const h = f.hunks[0];
    if (!h) throw new Error("no hunk");
    expect(h.coords.newLines).toBe(0);
    const gaps = fileGaps(f, [h.id]);
    expect(gaps.some((g) => g.position === "before")).toBe(false);
    expect(gaps.find((g) => g.position === "after")?.segments).toEqual([
      { kind: "unchanged", newStart: 1, newEnd: null, oldStart: 2 },
    ]);
  });

  it("maps a middle deletion (@@ -5,2 +4,0 @@): before 1-4/old 1, after new 5/old 7", async () => {
    const diff = [
      "diff --git a/mid.ts b/mid.ts",
      "index 1111111..2222222 100644",
      "--- a/mid.ts",
      "+++ b/mid.ts",
      "@@ -5,2 +4,0 @@ context",
      "-removed line five",
      "-removed line six",
      "",
    ].join("\n");
    const f = await parseFile(diff);
    const h = f.hunks[0];
    if (!h) throw new Error("no hunk");
    expect(h.coords.newStart).toBe(4);
    expect(h.coords.newLines).toBe(0);
    const gaps = fileGaps(f, [h.id]);
    expect(gaps.find((g) => g.position === "before")?.segments).toEqual([
      { kind: "unchanged", newStart: 1, newEnd: 4, oldStart: 1 },
    ]);
    expect(gaps.find((g) => g.position === "after")?.segments).toEqual([
      { kind: "unchanged", newStart: 5, newEnd: null, oldStart: 7 },
    ]);
  });
});
