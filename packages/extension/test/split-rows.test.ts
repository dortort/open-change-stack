import type { ParsedLine } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { toSplitRows } from "../src/shared/split-rows.ts";

function line(kind: ParsedLine["kind"], content: string, oldLine: number | null, newLine: number | null): ParsedLine {
  return { kind, content, oldLine, newLine, position: 0, noNewlineAtEof: false };
}

describe("toSplitRows", () => {
  it("fills both cells for a context line", () => {
    const ctx = line("context", "same", 1, 1);
    expect(toSplitRows([ctx])).toEqual([{ left: ctx, right: ctx, kind: "context" }]);
  });

  it("pairs a del run with the following add run index-wise", () => {
    const d1 = line("del", "old1", 1, null);
    const d2 = line("del", "old2", 2, null);
    const a1 = line("add", "new1", null, 1);
    const a2 = line("add", "new2", null, 2);
    expect(toSplitRows([d1, d2, a1, a2])).toEqual([
      { left: d1, right: a1, kind: "change" },
      { left: d2, right: a2, kind: "change" },
    ]);
  });

  it("pads with null fillers when the del run is longer", () => {
    const d1 = line("del", "old1", 1, null);
    const d2 = line("del", "old2", 2, null);
    const a1 = line("add", "new1", null, 1);
    expect(toSplitRows([d1, d2, a1])).toEqual([
      { left: d1, right: a1, kind: "change" },
      { left: d2, right: null, kind: "change" },
    ]);
  });

  it("pads with null fillers when the add run is longer", () => {
    const d1 = line("del", "old1", 1, null);
    const a1 = line("add", "new1", null, 1);
    const a2 = line("add", "new2", null, 2);
    expect(toSplitRows([d1, a1, a2])).toEqual([
      { left: d1, right: a1, kind: "change" },
      { left: null, right: a2, kind: "change" },
    ]);
  });

  it("gives left null for an add run with no preceding del run", () => {
    const a1 = line("add", "new1", null, 1);
    expect(toSplitRows([a1])).toEqual([{ left: null, right: a1, kind: "change" }]);
  });

  it("gives right null for a lone del run (del then context)", () => {
    const d1 = line("del", "old1", 1, null);
    const ctx = line("context", "same", 2, 1);
    expect(toSplitRows([d1, ctx])).toEqual([
      { left: d1, right: null, kind: "change" },
      { left: ctx, right: ctx, kind: "context" },
    ]);
  });
});
