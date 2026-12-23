import type { ParsedLine, SemanticMove } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { isMovedLine } from "../src/ui/model.ts";

const crossFileMove: SemanticMove = {
  id: "m",
  from: { file: "src/a.ts", start_line: 10, end_line: 12, side: "LEFT" },
  to: { file: "src/b.ts", start_line: 20, end_line: 22, side: "RIGHT" },
  similarity: 0.95,
  token_edits: 0,
  summary: "",
  covered_hunk_ids: ["h_a", "h_b"],
};

function line(kind: ParsedLine["kind"], oldLine: number | null, newLine: number | null): ParsedLine {
  return { kind, content: "x", oldLine, newLine, position: 0, noNewlineAtEof: false };
}

describe("isMovedLine respects the move's file paths (contract 3.3, item 1)", () => {
  it("hides the source del lines in the from file and the destination add lines in the to file", () => {
    expect(isMovedLine(line("del", 11, null), [crossFileMove], "src/a.ts", "src/a.ts")).toBe(true);
    expect(isMovedLine(line("add", null, 21), [crossFileMove], "src/b.ts", "src/b.ts")).toBe(true);
  });

  it("keeps an add/context line in the from file whose newLine falls in the to range", () => {
    expect(isMovedLine(line("add", null, 21), [crossFileMove], "src/a.ts", "src/a.ts")).toBe(false);
    expect(isMovedLine(line("context", 21, 21), [crossFileMove], "src/a.ts", "src/a.ts")).toBe(false);
  });

  it("keeps a del line in the to file whose oldLine falls in the from range", () => {
    expect(isMovedLine(line("del", 11, null), [crossFileMove], "src/b.ts", "src/b.ts")).toBe(false);
  });

  it("uses the renamed hunk's old-side path for its del lines", () => {
    const rename: SemanticMove = {
      ...crossFileMove,
      from: { file: "src/old.ts", start_line: 10, end_line: 12, side: "LEFT" },
      to: { file: "src/new.ts", start_line: 20, end_line: 22, side: "RIGHT" },
    };
    expect(isMovedLine(line("del", 11, null), [rename], "src/old.ts", "src/new.ts")).toBe(true);
    expect(isMovedLine(line("add", null, 21), [rename], "src/old.ts", "src/new.ts")).toBe(true);
  });
});
