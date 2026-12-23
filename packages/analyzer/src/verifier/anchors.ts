import type { ParsedHunk } from "@open-changestack/schema";

export function focusRange(hunk: ParsedHunk): [number, number] {
  const { oldStart, oldLines, newStart, newLines } = hunk.coords;
  if (newLines > 0) return [newStart, newStart + newLines - 1];
  return [oldStart, oldStart + oldLines - 1];
}

export function sideRange(hunk: ParsedHunk, side: "LEFT" | "RIGHT"): [number, number] | null {
  const { oldStart, oldLines, newStart, newLines } = hunk.coords;
  if (side === "RIGHT") {
    return newLines > 0 ? [newStart, newStart + newLines - 1] : null;
  }
  return oldLines > 0 ? [oldStart, oldStart + oldLines - 1] : null;
}

export interface Anchored {
  start: number;
  end: number;
}

export function anchorFinding(
  fileHunks: ParsedHunk[],
  side: "LEFT" | "RIGHT",
  start: number,
  end: number,
): Anchored | null {
  let bestOverlap = 0;
  let best: Anchored | null = null;
  for (const hunk of fileHunks) {
    const range = sideRange(hunk, side);
    if (range === null) continue;
    const [rs, re] = range;
    const overlapStart = Math.max(start, rs);
    const overlapEnd = Math.min(end, re);
    const overlap = overlapEnd - overlapStart + 1;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = { start: overlapStart, end: overlapEnd };
    }
  }
  return best;
}
