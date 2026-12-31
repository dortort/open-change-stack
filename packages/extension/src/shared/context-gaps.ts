import type { FileStatus, ParsedHunk } from "@open-changestack/schema";

export type GapSegment =
  | { kind: "unchanged"; newStart: number; newEnd: number | null; oldStart: number }
  | { kind: "hunk"; hunkId: string };

export interface FileGap {
  position: "before" | "after";
  anchorHunkId: string;
  segments: GapSegment[];
}

interface GapFile {
  status: FileStatus;
  isBinary: boolean;
  hunks: readonly ParsedHunk[];
}

// The last unchanged new-side line before a hunk's change region. A pure-deletion
// hunk (newLines === 0) sits after line newStart, so that line is still "before" it.
function runEndBefore(h: ParsedHunk): number {
  return h.coords.newLines === 0 ? h.coords.newStart : h.coords.newStart - 1;
}

// The first new-side line after a hunk.
function nextNewAfter(h: ParsedHunk): number {
  return h.coords.newLines === 0 ? h.coords.newStart + 1 : h.coords.newStart + h.coords.newLines;
}

export function fileGaps(file: GapFile, shownHunkIds: readonly string[]): FileGap[] {
  const allowUnchanged =
    !file.isBinary && (file.status === "modified" || file.status === "renamed" || file.status === "copied");
  const live = [...file.hunks].sort(
    (a, b) => a.coords.newStart - b.coords.newStart || a.coords.oldStart - b.coords.oldStart,
  );
  const shownSet = new Set(shownHunkIds);
  const shown = live.filter((h) => shownSet.has(h.id));
  if (shown.length === 0) return [];

  const oldStartFor = (newStart: number): number => {
    let delta = 0;
    for (const h of live) {
      if (h.coords.newStart < newStart) delta += h.coords.newLines - h.coords.oldLines;
    }
    return newStart - delta;
  };

  const buildSegments = (from: number, to: number | null, inRegion: ParsedHunk[]): GapSegment[] => {
    const segments: GapSegment[] = [];
    let cursor = from;
    for (const u of inRegion) {
      const runEnd = runEndBefore(u);
      if (allowUnchanged && cursor <= runEnd) {
        segments.push({ kind: "unchanged", newStart: cursor, newEnd: runEnd, oldStart: oldStartFor(cursor) });
      }
      segments.push({ kind: "hunk", hunkId: u.id });
      cursor = nextNewAfter(u);
    }
    if (allowUnchanged) {
      if (to === null) {
        segments.push({ kind: "unchanged", newStart: cursor, newEnd: null, oldStart: oldStartFor(cursor) });
      } else if (cursor <= to) {
        segments.push({ kind: "unchanged", newStart: cursor, newEnd: to, oldStart: oldStartFor(cursor) });
      }
    }
    return segments;
  };

  const gaps: FileGap[] = [];
  let prevEnd = 0;
  for (const s of shown) {
    const from = prevEnd + 1;
    const to = runEndBefore(s);
    const inRegion = live.filter(
      (h) => !shownSet.has(h.id) && h.coords.newStart > prevEnd && h.coords.newStart < s.coords.newStart,
    );
    const segments = buildSegments(from, to, inRegion);
    if (segments.length > 0) gaps.push({ position: "before", anchorHunkId: s.id, segments });
    prevEnd = nextNewAfter(s) - 1;
  }

  const last = shown[shown.length - 1];
  if (last) {
    const from = nextNewAfter(last);
    const inRegion = live.filter((h) => !shownSet.has(h.id) && h.coords.newStart > last.coords.newStart);
    const segments = buildSegments(from, null, inRegion);
    if (segments.length > 0) gaps.push({ position: "after", anchorHunkId: last.id, segments });
  }

  return gaps;
}
