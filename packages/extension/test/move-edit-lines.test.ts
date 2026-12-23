import type { ParsedHunk, ParsedLine, SemanticMove } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { type DisplayLayer, editLinesFor } from "../src/ui/model.ts";

function line(kind: ParsedLine["kind"], content: string, oldLine: number | null, newLine: number | null): ParsedLine {
  return { kind, content, oldLine, newLine, position: 0, noNewlineAtEof: false };
}

function displayHunk(hunkId: string, path: string, lines: ParsedLine[]): DisplayLayer["hunks"][number] {
  return {
    hunkId,
    file: path,
    note: null,
    focusLines: null,
    stale: false,
    hunk: { id: hunkId, path, oldPath: null, lines } as unknown as ParsedHunk,
  };
}

describe("editLinesFor restricts lines to the move's own files (AA54)", () => {
  const move: SemanticMove = {
    id: "m1",
    from: { file: "A.ts", start_line: 10, end_line: 40, side: "LEFT" },
    to: { file: "B.ts", start_line: 1, end_line: 30, side: "RIGHT" },
    similarity: 0.95,
    token_edits: 2,
    summary: "moved block",
    covered_hunk_ids: ["hA", "hB"],
  };

  const layer = {
    hunks: [
      displayHunk("hA", "A.ts", [
        line("del", "A-del-20", 20, null),
        line("add", "A-add-5", null, 5),
        line("context", "A-context-25", 25, 25),
      ]),
      displayHunk("hB", "B.ts", [line("add", "B-add-10", null, 10), line("del", "B-del-20", 20, null)]),
    ],
  } as unknown as DisplayLayer;

  it("lists only the from-file deletions and to-file additions/context", () => {
    const result = editLinesFor(layer, move);
    expect(result).toEqual(["- A-del-20", "+ B-add-10"]);
  });

  it("excludes same-range lines that belong to the wrong file", () => {
    const result = editLinesFor(layer, move);
    expect(result).not.toContain("+ A-add-5");
    expect(result).not.toContain("  A-context-25");
    expect(result).not.toContain("- B-del-20");
  });
});
