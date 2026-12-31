import type { Finding, ParsedHunk, SemanticMove } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import {
  buildRefIndex,
  type RefModel,
  type RefToken,
  resolveFindingTarget,
  tokenizeRefs,
} from "../src/shared/ref-tokens.ts";

const H_STORE = "h_e3c6f286966c";
const H_POLICY = "h_5d294a9d3784";

function hunk(id: string, path: string, newStart: number, newLines: number): ParsedHunk {
  return {
    id,
    path,
    coords: { path, oldStart: newStart, oldLines: newLines, newStart, newLines },
  } as unknown as ParsedHunk;
}

const MOVE: SemanticMove = {
  id: "m1",
  from: { file: "src/auth.ts", start_line: 8, end_line: 11, side: "LEFT" },
  to: { file: "src/middleware/auth.ts", start_line: 8, end_line: 11, side: "RIGHT" },
  similarity: 0.91,
  token_edits: 4,
  summary: "moved",
  covered_hunk_ids: [H_STORE],
};

const FINDING: Finding = {
  id: "finding-burst",
  severity: "major",
  category: "correctness",
  title: "Burst allowance is never replenished per window",
  explanation: "x",
  location: { file: "src/limiter/store.ts", start_line: 10, end_line: 10, side: "RIGHT" },
  layer_id: "layer-core",
} as unknown as Finding;

function makeModel(): RefModel {
  const layers: RefModel["layers"] = [
    {
      id: "layer-policy",
      order: 1,
      title: "Policy",
      isVirtual: false,
      hunks: [{ hunkId: H_POLICY, file: "src/limiter/policy.ts", hunk: hunk(H_POLICY, "src/limiter/policy.ts", 1, 3) }],
      moves: [],
      findings: [],
    },
    {
      id: "layer-core",
      order: 2,
      title: "Core",
      isVirtual: false,
      hunks: [{ hunkId: H_STORE, file: "src/limiter/store.ts", hunk: hunk(H_STORE, "src/limiter/store.ts", 7, 14) }],
      moves: [MOVE],
      findings: [FINDING],
    },
    {
      id: "core",
      order: 3,
      title: "Bare word layer",
      isVirtual: false,
      hunks: [{ hunkId: "h_aaaaaaaaaaaa", file: "src/x.ts", hunk: hunk("h_aaaaaaaaaaaa", "src/x.ts", 1, 1) }],
      moves: [],
      findings: [],
    },
    {
      id: "auth-mw",
      order: 4,
      title: "Prefixed layer",
      isVirtual: false,
      hunks: [{ hunkId: "h_bbbbbbbbbbbb", file: "src/y.ts", hunk: hunk("h_bbbbbbbbbbbb", "src/y.ts", 1, 1) }],
      moves: [],
      findings: [],
    },
  ];
  const byHunk = new Map<string, { id: string; order: number; title: string }>();
  for (const l of layers) for (const h of l.hunks) if (!byHunk.has(h.hunkId)) byHunk.set(h.hunkId, l);
  return {
    layers,
    cohorts: [{ id: "cohort-x", title: "Rate limiting" }],
    findings: [FINDING],
    layerOfHunk: (id) => byHunk.get(id) ?? null,
  };
}

const index = buildRefIndex(makeModel());

function refs(tokens: RefToken[]): Extract<RefToken, { kind: "ref" }>[] {
  return tokens.filter((t): t is Extract<RefToken, { kind: "ref" }> => t.kind === "ref");
}

function textOf(tokens: RefToken[]): string {
  return tokens.map((t) => (t.kind === "ref" ? t.label : t.text)).join("");
}

describe("resolveFindingTarget", () => {
  const model = makeModel();
  const base = {
    id: "f",
    severity: "major",
    category: "correctness",
    title: "t",
    explanation: "e",
  } as unknown as Finding;

  it("resolves to a hunk of the declared layer", () => {
    const f = {
      ...base,
      layer_id: "layer-core",
      location: { file: "src/limiter/store.ts", start_line: 10, end_line: 10, side: "RIGHT" },
    } as Finding;
    expect(resolveFindingTarget(model, f)).toEqual({ layerId: "layer-core", hunkId: H_STORE });
  });

  it("falls back to the owning layer when the line sits in another layer's hunk", () => {
    const f = {
      ...base,
      layer_id: "layer-policy",
      location: { file: "src/limiter/store.ts", start_line: 10, end_line: 10, side: "RIGHT" },
    } as Finding;
    expect(resolveFindingTarget(model, f)).toEqual({ layerId: "layer-core", hunkId: H_STORE });
  });

  it("returns a null hunk and the declared layer when no live hunk contains the line", () => {
    const f = {
      ...base,
      layer_id: "layer-core",
      location: { file: "src/limiter/store.ts", start_line: 999, end_line: 999, side: "RIGHT" },
    } as Finding;
    expect(resolveFindingTarget(model, f)).toEqual({ layerId: "layer-core", hunkId: null });
  });
});

describe("tokenizeRefs labels", () => {
  it("matches a hunk label and resolves it to its layer and hunk", () => {
    const toks = tokenizeRefs("the store change at src/limiter/store.ts lines 7-20 matters", index);
    const r = refs(toks);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ label: "src/limiter/store.ts lines 7-20", layerId: "layer-core", hunkId: H_STORE });
  });

  it("resolves a raw hunk id to its label", () => {
    const r = refs(tokenizeRefs(`see ${H_STORE} here`, index));
    expect(r[0]).toMatchObject({ label: "src/limiter/store.ts lines 7-20", layerId: "layer-core", hunkId: H_STORE });
  });
});

describe("tokenizeRefs layer ids", () => {
  it("matches a bare layer id and labels it layer N", () => {
    const r = refs(tokenizeRefs("handled in layer-core now", index));
    expect(r[0]).toMatchObject({ label: "layer 2", layerId: "layer-core", hunkId: null });
  });

  it("matches layer 2 and capitalises only at a sentence start", () => {
    expect(refs(tokenizeRefs("see layer 2 details", index))[0]?.label).toBe("layer 2");
    expect(refs(tokenizeRefs("layer 2 is first", index))[0]?.label).toBe("Layer 2");
  });

  it("leaves a digit-free id without - or _ as text (core stays text)", () => {
    const toks = tokenizeRefs("the core module", index);
    expect(refs(toks)).toHaveLength(0);
    expect(textOf(toks)).toBe("the core module");
  });

  it("only matches a prefixed id after the word layer", () => {
    expect(refs(tokenizeRefs("auth-mw alone", index))).toHaveLength(0);
    expect(refs(tokenizeRefs("in layer auth-mw", index))[0]).toMatchObject({ layerId: "auth-mw" });
  });

  it("NEGATIVE CONTROL: ids inside a path stay text", () => {
    const toks = tokenizeRefs("edit src/layer-core/x.ts and src/m1/x.ts please", index);
    expect(refs(toks)).toHaveLength(0);
    expect(textOf(toks)).toBe("edit src/layer-core/x.ts and src/m1/x.ts please");
  });
});

describe("tokenizeRefs move references", () => {
  it("targets the first live covered hunk, not the layer's first hunk", () => {
    const hA = "h_111111111111";
    const hB = "h_222222222222";
    const move: SemanticMove = {
      id: "m2",
      from: { file: "src/old.ts", start_line: 3, end_line: 9, side: "LEFT" },
      to: { file: "src/new.ts", start_line: 3, end_line: 9, side: "RIGHT" },
      similarity: 0.9,
      token_edits: 2,
      summary: "s",
      covered_hunk_ids: [hB],
    };
    const model: RefModel = {
      layers: [
        {
          id: "L",
          order: 1,
          title: "L",
          isVirtual: false,
          hunks: [
            { hunkId: hA, file: "src/new.ts", hunk: hunk(hA, "src/new.ts", 1, 2) },
            { hunkId: hB, file: "src/new.ts", hunk: hunk(hB, "src/new.ts", 3, 7) },
          ],
          moves: [move],
          findings: [],
        },
      ],
      cohorts: [],
      findings: [],
      layerOfHunk: (id) => (id === hA || id === hB ? { id: "L", order: 1, title: "L" } : null),
    };
    const r = refs(tokenizeRefs("see m2 here", buildRefIndex(model)));
    expect(r[0]).toMatchObject({ layerId: "L", hunkId: hB });
  });
});

describe("tokenizeRefs findings, cohorts and unknowns", () => {
  it("resolves a finding id to a ref at its live hunk", () => {
    const r = refs(tokenizeRefs("tracked by finding-burst today", index));
    expect(r[0]).toMatchObject({
      label: 'the "Burst allowance is never replenished per window" finding',
      layerId: "layer-core",
      hunkId: H_STORE,
    });
  });

  it("renders a cohort id as text, not a ref", () => {
    const toks = tokenizeRefs("in cohort-x group", index);
    expect(refs(toks)).toHaveLength(0);
    expect(textOf(toks)).toContain('the "Rate limiting" group');
  });

  it("keeps a known stale hunk id as a ref to its file, reserving another change for unknown ids", () => {
    const stale = "h_333333333333";
    const model: RefModel = {
      layers: [
        {
          id: "L",
          order: 1,
          title: "L",
          isVirtual: false,
          hunks: [{ hunkId: stale, file: "src/gone.ts", hunk: null }],
          moves: [],
          findings: [],
        },
      ],
      cohorts: [],
      findings: [],
      layerOfHunk: (id) => (id === stale ? { id: "L", order: 1, title: "L" } : null),
    };
    const idx = buildRefIndex(model);
    expect(refs(tokenizeRefs(`change ${stale} now`, idx))[0]).toMatchObject({
      label: "src/gone.ts",
      layerId: "L",
      hunkId: stale,
    });
    const unknown = tokenizeRefs("change h_444444444444 now", idx);
    expect(refs(unknown)).toHaveLength(0);
    expect(textOf(unknown)).toBe("change another change now");
  });

  it("renders an unknown hunk id as another change", () => {
    const toks = tokenizeRefs("changed h_ffffffffffff somewhere", index);
    expect(refs(toks)).toHaveLength(0);
    expect(textOf(toks)).toBe("changed another change somewhere");
  });
});

describe("tokenizeRefs code spans and emphasis", () => {
  it("turns a code span that is exactly a hunk id into a ref", () => {
    const r = refs(tokenizeRefs(`\`${H_STORE}\``, index));
    expect(r[0]).toMatchObject({ layerId: "layer-core", hunkId: H_STORE });
  });

  it("replaces a hunk id inside a longer code span and keeps it as code", () => {
    const toks = tokenizeRefs(`\`call(${H_STORE})\``, index);
    const code = toks.find((t) => t.kind === "code");
    expect(code).toBeDefined();
    expect(code?.kind === "code" && code.text).toBe("call(src/limiter/store.ts lines 7-20)");
  });

  it("strips emphasis markers but keeps __init__", () => {
    expect(textOf(tokenizeRefs("**bold** and __a b__ but __init__ stays", index))).toBe(
      "bold and a b but __init__ stays",
    );
  });

  it("keeps a code span that is a non-matching id as code (core)", () => {
    expect(tokenizeRefs("`core`", index)).toEqual([{ kind: "code", text: "core" }]);
  });

  it("keeps a code span that is a bare prefixed id as code (auth-mw)", () => {
    expect(tokenizeRefs("`auth-mw`", index)).toEqual([{ kind: "code", text: "auth-mw" }]);
  });

  it("resolves a prefixed id inside a code span (layer auth-mw)", () => {
    expect(refs(tokenizeRefs("`layer auth-mw`", index))[0]).toMatchObject({ layerId: "auth-mw" });
  });

  it("resolves a code span that is only a live hunk id to its label ref", () => {
    const r = refs(tokenizeRefs(`\`${H_STORE}\``, index));
    expect(r[0]).toMatchObject({ label: "src/limiter/store.ts lines 7-20", hunkId: H_STORE });
  });

  it("with a null index only handles code spans and emphasis", () => {
    const toks = tokenizeRefs(`**x** ${H_STORE} \`code\``, null);
    expect(refs(toks)).toHaveLength(0);
    expect(toks.some((t) => t.kind === "code")).toBe(true);
    expect(textOf(toks)).toBe(`x ${H_STORE} code`);
  });

  it("capitalises the word the but not a filename that begins with the", () => {
    const model = makeModel();
    (model.layers as RefModel["layers"][number][]).push({
      id: "layer-theme",
      order: 9,
      title: "Theme",
      isVirtual: false,
      hunks: [{ hunkId: "h_cccccccccccc", file: "theme.ts", hunk: hunk("h_cccccccccccc", "theme.ts", 5, 1) }],
      moves: [],
      findings: [],
    });
    const idx = buildRefIndex(model);
    expect(refs(tokenizeRefs("theme.ts line 5 changed", idx))[0]?.label).toBe("theme.ts line 5");
    expect(refs(tokenizeRefs("finding-burst is relevant", idx))[0]?.label).toMatch(/^The "/);
  });

  it("matches the longest candidate (full label, not a prefix)", () => {
    const r = refs(tokenizeRefs("src/limiter/store.ts lines 7-20", index));
    expect(r).toHaveLength(1);
    expect(r[0]?.label).toBe("src/limiter/store.ts lines 7-20");
  });
});
