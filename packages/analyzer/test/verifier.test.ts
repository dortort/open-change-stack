import { readFile } from "node:fs/promises";
import type { LlmOutput, ParsedDiff } from "@open-changestack/schema";
import { parseUnifiedDiff } from "@open-changestack/schema";
import { fixturePath, GATEWAY_META, gatewayIsLinguistGenerated } from "@open-changestack/test-support";
import { beforeAll, describe, expect, test } from "vitest";
import { MAX_SUGGESTION_CHARS, MAX_SUGGESTION_LINES } from "../src/constants.ts";
import { mergeArtifact } from "../src/merge.ts";
import { createMermaidEvaluator, type MermaidEvaluator, verifyArtifact } from "../src/verifier.ts";

const POLICY = "h_5d294a9d3784"; // src/limiter/policy.ts, RIGHT range [1,15]
const STORE = "h_e3c6f286966c"; // src/limiter/store.ts
const GEN_LOCK = "h_22aaa7c327ab"; // generated

let diff: ParsedDiff;
const keepAll: MermaidEvaluator = {
  async evaluate() {
    return true;
  },
};
let realMermaid: MermaidEvaluator;

beforeAll(async () => {
  diff = await parseUnifiedDiff(await readFile(fixturePath("gateway.diff"), "utf8"), {
    isLinguistGenerated: gatewayIsLinguistGenerated,
  });
  realMermaid = await createMermaidEvaluator();
});

function baseLlm(): LlmOutput {
  return {
    overview: {
      headline: "Headline",
      narrative: "Narrative",
      risk_level: "low",
      affected_modules: [],
      breaking_risks: [],
    },
    cohorts: [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }],
    layers: [],
    findings: [],
  };
}

function layer(partial: Partial<LlmOutput["layers"][number]>): LlmOutput["layers"][number] {
  return {
    id: "L1",
    cohort_id: "c1",
    order: 1,
    title: "Layer",
    rationale: "rationale",
    risk: "low",
    diagram: null,
    hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }],
    ...partial,
  };
}

function finding(partial: Partial<LlmOutput["findings"][number]>): LlmOutput["findings"][number] {
  return {
    id: "F1",
    severity: "major",
    category: "correctness",
    title: "Finding",
    explanation: "explanation",
    location: { file: "src/limiter/policy.ts", start_line: 4, end_line: 4, side: "RIGHT" },
    layer_id: "L1",
    suggestion_code: null,
    ...partial,
  };
}

function verify(llm: LlmOutput, mermaid: MermaidEvaluator = keepAll) {
  const candidate = mergeArtifact({ llm, diff, snapshot: GATEWAY_META, model: "m", moves: [], upstreamCallers: [] });
  return verifyArtifact(candidate, { diff, mermaid });
}

describe("Stage D step 1: sanitize", () => {
  test("over-long strings are truncated to the schema limit with an ellipsis", async () => {
    const llm = baseLlm();
    llm.overview.headline = "x".repeat(200);
    const { artifact, report } = await verify(llm);
    expect(artifact.overview.headline).toHaveLength(140);
    expect(artifact.overview.headline.endsWith("…")).toBe(true);
    expect(report.truncatedFields).toContain("overview.headline");
  });

  test("I2: oversize suggestion_code is removed, not truncated", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.findings = [finding({ suggestion_code: "x".repeat(2001) })];
    const { artifact, report } = await verify(llm);
    expect(artifact.findings[0]?.suggestion_code).toBeUndefined();
    expect(report.droppedSuggestionIds).toContain("F1");
  });

  test("a suggestion over MAX_SUGGESTION_LINES lines is removed even under the char limit", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    const suggestion = Array.from({ length: MAX_SUGGESTION_LINES + 10 }, (_, i) => `a${i}`).join("\n");
    expect(suggestion.length).toBeLessThanOrEqual(MAX_SUGGESTION_CHARS);
    expect(suggestion.split("\n").length).toBeGreaterThan(MAX_SUGGESTION_LINES);
    llm.findings = [finding({ suggestion_code: suggestion })];
    const { artifact, report } = await verify(llm);
    expect(artifact.findings[0]?.suggestion_code).toBeUndefined();
    expect(report.droppedSuggestionIds).toContain("F1");
  });

  test("I2: a field quoting 5 manifest lines keeps 3 and appends the marker", async () => {
    const manifestLines = [...diff.manifest.values()]
      .flatMap((h) => h.lines.map((l) => l.content.trim()))
      .filter((l) => l.length >= 12);
    const quoted = [...new Set(manifestLines)].slice(0, 5);
    expect(quoted.length).toBe(5);
    const llm = baseLlm();
    llm.overview.narrative = quoted.join("\n");
    const { artifact, report } = await verify(llm);
    const kept = quoted.filter((q) => artifact.overview.narrative.includes(q));
    expect(kept.length).toBe(3);
    expect(artifact.overview.narrative).toContain("[quoted code removed]");
    expect(report.quotedCodeRemovedFields).toContain("overview.narrative");
  });
});

describe("Stage D step 2: reserved and duplicate ids", () => {
  test("reserved layer and cohort ids are renamed", async () => {
    const llm = baseLlm();
    llm.cohorts = [{ id: "cohort-other", order: 1, title: "C", intent: "i" }];
    llm.layers = [layer({ id: "layer-generated", cohort_id: "cohort-other" })];
    const { artifact, report } = await verify(llm);
    expect(artifact.layers.some((l) => l.id === "layer-llm-1")).toBe(true);
    expect(report.renamedIds).toContainEqual({ from: "layer-generated", to: "layer-llm-1" });
    expect(artifact.cohorts.some((c) => c.id === "cohort-llm-1")).toBe(true);
    expect(report.renamedIds).toContainEqual({ from: "cohort-other", to: "cohort-llm-1" });
  });

  test("a reserved client-remaining layer id is renamed to layer-llm-1", async () => {
    const llm = baseLlm();
    llm.layers = [layer({ id: "client-remaining" })];
    const { artifact, report } = await verify(llm);
    expect(artifact.layers.some((l) => l.id === "client-remaining")).toBe(false);
    expect(artifact.layers.some((l) => l.id === "layer-llm-1")).toBe(true);
    expect(report.renamedIds).toContainEqual({ from: "client-remaining", to: "layer-llm-1" });
  });

  test("duplicate layer ids are suffixed", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({ id: "dup", hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }] }),
      layer({ id: "dup", hunks: [{ hunk_id: STORE, note: null, focus_lines: null }] }),
    ];
    const { artifact } = await verify(llm);
    const ids = artifact.layers.map((l) => l.id);
    expect(ids).toContain("dup");
    expect(ids).toContain("dup-2");
  });

  test("duplicate cohort ids are suffixed", async () => {
    const llm = baseLlm();
    llm.cohorts = [
      { id: "dup", order: 1, title: "A", intent: "intent" },
      { id: "dup", order: 2, title: "B", intent: "intent" },
    ];
    llm.layers = [layer({ cohort_id: "dup" })];
    const { report } = await verify(llm);
    expect(report.renamedIds).toContainEqual({ from: "dup", to: "dup-2" });
  });

  test("duplicate finding ids are suffixed", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.findings = [finding({ id: "F" }), finding({ id: "F" })];
    const { artifact } = await verify(llm);
    const ids = artifact.findings.map((f) => f.id);
    expect(ids).toContain("F");
    expect(ids).toContain("F-2");
  });
});

describe("Stage D step 3: purge", () => {
  test("unknown, malformed and generated ids are purged; empty layers dropped", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({ id: "good", hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }] }),
      layer({
        id: "empty",
        hunks: [
          { hunk_id: "h_ffffffffffff", note: null, focus_lines: null },
          { hunk_id: "H_ABC", note: null, focus_lines: null },
          { hunk_id: GEN_LOCK, note: null, focus_lines: null },
        ],
      }),
    ];
    const { artifact, report } = await verify(llm);
    expect(artifact.layers.some((l) => l.id === "empty")).toBe(false);
    expect(report.droppedLayerIds).toContain("empty");
    expect(report.purgedHunkIds).toContain("h_ffffffffffff");
    expect(report.purgedHunkIds).toContain("H_ABC");
    expect(report.purgedHunkIds).toContain(GEN_LOCK);
  });

  test("focus_lines outside the hunk range are dropped, in-range kept", async () => {
    const llm = baseLlm();
    llm.layers = [layer({ hunks: [{ hunk_id: POLICY, note: null, focus_lines: [4, 10, 999] }] })];
    const { artifact } = await verify(llm);
    const ref = artifact.layers.flatMap((l) => l.hunks).find((h) => h.hunk_id === POLICY);
    expect(ref?.focus_lines).toEqual([4, 10]);
  });

  test("fractional focus_lines are dropped, not truncated into range", async () => {
    const llm = baseLlm();
    llm.layers = [layer({ hunks: [{ hunk_id: POLICY, note: null, focus_lines: [4.9, 10] }] })];
    const { artifact } = await verify(llm);
    const ref = artifact.layers.flatMap((l) => l.hunks).find((h) => h.hunk_id === POLICY);
    expect(ref?.focus_lines).toEqual([10]);
  });
});

describe("Stage D steps 5 and 7: findings", () => {
  test("a finding on a non-existent layer is re-pointed to layer-uncategorized", async () => {
    const llm = baseLlm();
    llm.layers = [layer({ hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }] })];
    llm.findings = [finding({ layer_id: "ghost" })];
    const { artifact, report } = await verify(llm);
    expect(report.repointedFindingIds).toContain("F1");
    expect(artifact.findings[0]?.layer_id).toBe("layer-uncategorized");
  });

  test("a finding that overlaps no hunk on its side is dropped", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.findings = [
      finding({ location: { file: "src/limiter/policy.ts", start_line: 9000, end_line: 9001, side: "RIGHT" } }),
    ];
    const { artifact, report } = await verify(llm);
    expect(report.droppedFindingIds).toContain("F1");
    expect(artifact.findings).toHaveLength(0);
  });

  test("a LEFT finding loses its suggestion_code", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.findings = [
      finding({
        location: { file: "src/limiter/policy.ts", start_line: 1, end_line: 1, side: "LEFT" },
        suggestion_code: "fix();",
      }),
    ];
    const { artifact, report } = await verify(llm);
    expect(artifact.findings[0]?.suggestion_code).toBeUndefined();
    expect(report.droppedSuggestionIds).toContain("F1");
  });
});

describe("Stage D step 6: node_links", () => {
  test("pairs are converted to a record; ids not in the layer's hunks are removed", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({
        diagram: {
          type: "flowchart",
          title: "D",
          mermaid: "flowchart TD\n  A --> B",
          node_links: [
            { node: "A", hunk_ids: [POLICY] },
            { node: "A", hunk_ids: [POLICY, STORE] },
            { node: "B", hunk_ids: [STORE] },
          ],
        },
        hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }],
      }),
    ];
    const { artifact } = await verify(llm, realMermaid);
    const d = artifact.layers.find((l) => l.diagram !== null)?.diagram;
    expect(d?.node_links).toEqual({ A: [POLICY] });
  });

  test("node names that are Object.prototype keys do not crash or pollute", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({
        diagram: {
          type: "flowchart",
          title: "D",
          mermaid: "flowchart TD\n  A --> B",
          node_links: [
            { node: "constructor", hunk_ids: [POLICY] },
            { node: "toString", hunk_ids: [POLICY] },
            { node: "hasOwnProperty", hunk_ids: [POLICY] },
            { node: "__proto__", hunk_ids: [POLICY] },
          ],
        },
        hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }],
      }),
    ];
    const { artifact } = await verify(llm, realMermaid);
    const links = artifact.layers.find((l) => l.diagram !== null)?.diagram?.node_links ?? {};
    expect(Object.hasOwn(links, "constructor")).toBe(true);
    expect(Object.hasOwn(links, "toString")).toBe(true);
    expect(Object.hasOwn(links, "hasOwnProperty")).toBe(true);
    expect(links["constructor"]).toEqual([POLICY]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("Stage D step 8: mermaid", () => {
  test("a diagram with a script tag is nulled", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({
        diagram: {
          type: "flowchart",
          title: "D",
          mermaid: "flowchart TD\n  A[<script>x</script>] --> B",
          node_links: [],
        },
      }),
    ];
    const { artifact, report } = await verify(llm, realMermaid);
    expect(artifact.layers[0]?.diagram).toBeNull();
    expect(report.nulledDiagramLayerIds).toContain("L1");
  });

  test("a diagram whose parsed type differs from its declared type is nulled", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({ diagram: { type: "sequence", title: "D", mermaid: "flowchart TD\n  A --> B", node_links: [] } }),
    ];
    const { artifact } = await verify(llm, realMermaid);
    expect(artifact.layers[0]?.diagram).toBeNull();
  });

  test("a valid matching diagram is kept", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({ diagram: { type: "flowchart", title: "D", mermaid: "flowchart TD\n  A --> B", node_links: [] } }),
    ];
    const { artifact } = await verify(llm, realMermaid);
    expect(artifact.layers[0]?.diagram).not.toBeNull();
  });
});
