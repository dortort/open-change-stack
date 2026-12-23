import type { ParsedLine } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { isFocusLine } from "../src/ui/model.ts";

function line(kind: ParsedLine["kind"], oldLine: number | null, newLine: number | null): ParsedLine {
  return { kind, content: "", oldLine, newLine, position: 0, noNewlineAtEof: false };
}

describe("isFocusLine (A33: focus_lines are new-side numbers)", () => {
  it("focuses the new-side line and never a deleted line that shares the number on the old side", () => {
    const focus = new Set([11]);
    const newLines = 2;
    const del = line("del", 11, null);
    const add = line("add", null, 11);
    expect(isFocusLine(add, focus, newLines)).toBe(true);
    expect(isFocusLine(del, focus, newLines)).toBe(false);
  });

  it("matches context lines by their new-side number", () => {
    const focus = new Set([10]);
    expect(isFocusLine(line("context", 9, 10), focus, 2)).toBe(true);
    expect(isFocusLine(line("context", 10, 11), focus, 2)).toBe(false);
  });

  it("falls back to old-side numbers for a hunk with no new-side lines", () => {
    const focus = new Set([11]);
    expect(isFocusLine(line("del", 11, null), focus, 0)).toBe(true);
    expect(isFocusLine(line("del", 10, null), focus, 0)).toBe(false);
  });

  it("never focuses when there are no focus lines", () => {
    expect(isFocusLine(line("add", null, 11), new Set(), 2)).toBe(false);
  });
});
