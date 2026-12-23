import type { HunkCoords, ParsedLine } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { askAiCode, askAiSelection } from "../src/ui/model.ts";

function coords(partial: Partial<HunkCoords>): HunkCoords {
  return { path: "p", oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, ...partial };
}

function line(kind: ParsedLine["kind"], content: string): ParsedLine {
  return { kind, content, oldLine: null, newLine: null, position: 0, noNewlineAtEof: false };
}

describe("askAiSelection (contract 5.10, item 14)", () => {
  it("labels a deletion-only hunk LEFT with a non-inverted old-side range", () => {
    const sel = askAiSelection({
      additions: 0,
      coords: coords({ oldStart: 10, oldLines: 3, newStart: 10, newLines: 0 }),
    });
    expect(sel).toEqual({ side: "LEFT", startLine: 10, endLine: 12 });
    expect(sel.endLine).toBeGreaterThanOrEqual(sel.startLine);
  });

  it("labels a hunk with additions RIGHT with the new-side range", () => {
    const sel = askAiSelection({
      additions: 2,
      coords: coords({ oldStart: 5, oldLines: 2, newStart: 5, newLines: 4 }),
    });
    expect(sel).toEqual({ side: "RIGHT", startLine: 5, endLine: 8 });
  });

  it("keeps a single-line range when the side has one line", () => {
    const sel = askAiSelection({
      additions: 0,
      coords: coords({ oldStart: 7, oldLines: 1, newStart: 7, newLines: 0 }),
    });
    expect(sel).toEqual({ side: "LEFT", startLine: 7, endLine: 7 });
  });
});

describe("askAiCode (finding 4: keep the +/- marker so del and add stay distinct)", () => {
  it("prefixes each line with its unified-diff marker", () => {
    const code = askAiCode({
      lines: [line("context", "const x = 1;"), line("del", "return a;"), line("add", "return b;")],
    });
    expect(code).toBe(" const x = 1;\n-return a;\n+return b;");
  });

  it("keeps a deleted line readable as removed, not present", () => {
    const code = askAiCode({ lines: [line("del", "return a;"), line("add", "return b;")] });
    expect(code).toContain("-return a;");
    expect(code).toContain("+return b;");
    expect(code).not.toBe("return a;\nreturn b;");
  });
});
