import { describe, expect, it } from "vitest";
import {
  type IdCandidate,
  type IdScanToken,
  hunkIdTokenRe,
  hunkLabel,
  idMatchMode,
  isHunkId,
  layerLabel,
  scanIdRefs,
  splitCodeSpans,
} from "../src/index.ts";

const coords = (oldStart: number, oldLines: number, newStart: number, newLines: number) => ({
  path: "x",
  oldStart,
  oldLines,
  newStart,
  newLines,
});

function roundTrip(tokens: IdScanToken[]): string {
  return tokens.map((t) => (t.type === "text" ? t.value : t.raw)).join("");
}

describe("hunkLabel", () => {
  it("renders a multi-line new-side range", () => {
    expect(hunkLabel("src/app.ts", coords(1, 1, 10, 5))).toBe("src/app.ts lines 10-14");
  });
  it("renders a single new-side line", () => {
    expect(hunkLabel("src/app.ts", coords(1, 1, 10, 1))).toBe("src/app.ts line 10");
  });
  it("renders a deletion-only range on the old side", () => {
    expect(hunkLabel("src/app.ts", coords(5, 3, 5, 0))).toBe("src/app.ts old lines 5-7");
  });
  it("renders a deletion-only single old line", () => {
    expect(hunkLabel("src/app.ts", coords(5, 1, 5, 0))).toBe("src/app.ts old line 5");
    expect(hunkLabel("src/app.ts", coords(5, 0, 5, 0))).toBe("src/app.ts old line 5");
  });
});

describe("layerLabel", () => {
  it("renders a layer order", () => {
    expect(layerLabel(3)).toBe("layer 3");
  });
});

describe("isHunkId", () => {
  it("matches only the canonical shape", () => {
    expect(isHunkId("h_0123456789ab")).toBe(true);
    expect(isHunkId("h_0123456789")).toBe(false);
    expect(isHunkId("H_0123456789AB")).toBe(false);
  });
});

describe("idMatchMode (AA67(b) examples)", () => {
  it("classifies each example", () => {
    expect(idMatchMode("core", "layer")).toBeNull();
    expect(idMatchMode("l1", "layer")).toBe("bare");
    expect(idMatchMode("layer-core", "layer")).toBe("bare");
    expect(idMatchMode("llm-store", "layer")).toBe("prefixed");
    expect(idMatchMode("data-model", "layer")).toBe("prefixed");
    expect(idMatchMode("h_0123456789ab", "layer")).toBeNull();
  });
  it("handles the label and hunk kinds", () => {
    expect(idMatchMode("anything at all", "label")).toBe("bare");
    expect(idMatchMode("h_0123456789ab", "hunk")).toBe("bare");
    expect(idMatchMode("not-a-hunk", "hunk")).toBeNull();
  });
});

describe("hunkIdTokenRe", () => {
  it("returns independent global regexes", () => {
    const re1 = hunkIdTokenRe();
    const re2 = hunkIdTokenRe();
    expect(re1.test("h_0123456789ab")).toBe(true);
    expect(re1.lastIndex).toBeGreaterThan(0);
    // re1.lastIndex advanced; re2 must be unaffected (fresh regex each call)
    expect(re2.lastIndex).toBe(0);
    expect(re2.test("h_0123456789ab")).toBe(true);
  });
});

describe("scanIdRefs", () => {
  const cands: IdCandidate[] = [
    { kind: "move", id: "m1" },
    { kind: "layer", id: "layer-core" },
    { kind: "layer", id: "l1" },
    { kind: "layer", id: "llm-store" },
    { kind: "hunk", id: "h_0123456789ab" },
  ];

  it("leaves path-embedded ids untouched", () => {
    for (const text of ["src/m1/x.ts", "src/layer-core/x.ts", "src/h_0123456789ab.ts", "layer-core.ts"]) {
      const tokens = scanIdRefs(text, cands);
      expect(tokens).toEqual([{ type: "text", value: text }]);
    }
  });

  it("matches a sentence-final id", () => {
    const tokens = scanIdRefs("Fixed in l1.", cands);
    const ids = tokens.filter((t): t is Extract<IdScanToken, { type: "id" }> => t.type === "id");
    expect(ids).toHaveLength(1);
    expect(ids[0]?.id).toBe("l1");
    expect(roundTrip(tokens)).toBe("Fixed in l1.");
  });

  it("requires the prefix for a prefixed id", () => {
    expect(scanIdRefs("llm-store changed", cands)).toEqual([{ type: "text", value: "llm-store changed" }]);
    const tokens = scanIdRefs("layer llm-store changed", cands);
    const id = tokens.find((t): t is Extract<IdScanToken, { type: "id" }> => t.type === "id");
    expect(id?.id).toBe("llm-store");
    expect(id?.raw).toBe("layer llm-store");
    expect(id?.prefixed).toBe(true);
  });

  it("prefers the longest match (prefix + bare id)", () => {
    const tokens = scanIdRefs("layer l1 wins", cands);
    const id = tokens.find((t): t is Extract<IdScanToken, { type: "id" }> => t.type === "id");
    expect(id?.raw).toBe("layer l1");
  });

  it("breaks ties by kind precedence", () => {
    const tie: IdCandidate[] = [
      { kind: "layer", id: "shared-7" },
      { kind: "move", id: "shared-7" },
    ];
    const tokens = scanIdRefs("shared-7", tie);
    const id = tokens.find((t): t is Extract<IdScanToken, { type: "id" }> => t.type === "id");
    expect(id?.kind).toBe("move");
  });

  it("reports an unknown hunk id token", () => {
    const tokens = scanIdRefs("see h_ffffffffffff here", cands);
    expect(tokens.some((t) => t.type === "unknown-hunk" && t.raw === "h_ffffffffffff")).toBe(true);
    expect(roundTrip(tokens)).toBe("see h_ffffffffffff here");
  });

  it("does not rescan a label candidate", () => {
    const label = "src/limiter/store.ts lines 7-20";
    const withLabel: IdCandidate[] = [{ kind: "label", id: label }, ...cands];
    const tokens = scanIdRefs(`see ${label} now`, withLabel);
    const id = tokens.find((t): t is Extract<IdScanToken, { type: "id" }> => t.type === "id");
    expect(id?.kind).toBe("label");
    expect(id?.raw).toBe(label);
    expect(roundTrip(tokens)).toBe(`see ${label} now`);
  });

  it("round-trips arbitrary inputs", () => {
    for (const text of [
      "layer l1 and h_0123456789ab then layer llm-store.",
      "Start. layer l1 at sentence start",
      "m1 moved near src/m1/keep.ts and h_ffffffffffff",
      "nothing to match here",
    ]) {
      expect(roundTrip(scanIdRefs(text, cands))).toBe(text);
    }
  });

  it("marks sentence starts", () => {
    const tokens = scanIdRefs("layer l1 opens.", cands);
    const first = tokens.find((t): t is Extract<IdScanToken, { type: "id" }> => t.type === "id");
    expect(first?.sentenceStart).toBe(true);
  });
});

describe("splitCodeSpans (AA63 grammar)", () => {
  it("splits a balanced single-backtick span from the surrounding text", () => {
    expect(splitCodeSpans("use `foo` here")).toEqual([
      { type: "text", value: "use " },
      { type: "code", value: "foo" },
      { type: "text", value: " here" },
    ]);
  });

  it("keeps an unbalanced backtick as plain text", () => {
    expect(splitCodeSpans("`unbalanced")).toEqual([{ type: "text", value: "`unbalanced" }]);
    expect(splitCodeSpans("trailing`")).toEqual([{ type: "text", value: "trailing`" }]);
  });

  it("never treats an empty, double or triple backtick run as a span", () => {
    expect(splitCodeSpans("a `` b")).toEqual([{ type: "text", value: "a `` b" }]);
    expect(splitCodeSpans("``x``")).toEqual([{ type: "text", value: "``x``" }]);
    expect(splitCodeSpans("```x```")).toEqual([{ type: "text", value: "```x```" }]);
  });

  it("rejects a span whose content exceeds 200 characters and accepts 200", () => {
    const long = "x".repeat(201);
    expect(splitCodeSpans(`\`${long}\``)).toEqual([{ type: "text", value: `\`${long}\`` }]);
    const ok = "y".repeat(200);
    expect(splitCodeSpans(`\`${ok}\``)).toEqual([{ type: "code", value: ok }]);
  });

  it("does not let a newline or carriage return live inside a span", () => {
    expect(splitCodeSpans("`a\nb`")).toEqual([{ type: "text", value: "`a\nb`" }]);
    expect(splitCodeSpans("`a\rb`")).toEqual([{ type: "text", value: "`a\rb`" }]);
    expect(splitCodeSpans("`a\r\nb`")).toEqual([{ type: "text", value: "`a\r\nb`" }]);
  });

  it("keeps injection payloads intact inside the code segment", () => {
    expect(splitCodeSpans("x `<script>@user [a](javascript:x) ://y` z")).toEqual([
      { type: "text", value: "x " },
      { type: "code", value: "<script>@user [a](javascript:x) ://y" },
      { type: "text", value: " z" },
    ]);
  });
});
