import { readFile } from "node:fs/promises";
import type {
  ChangeStackArtifactV1,
  LlmOutput,
  ParsedDiff,
  ParsedHunk,
  SemanticMove,
  VerifierReport,
} from "@open-changestack/schema";
import { parseUnifiedDiff, STRING_LIMITS } from "@open-changestack/schema";
import { fixturePath, GATEWAY_META, gatewayIsLinguistGenerated } from "@open-changestack/test-support";
import { beforeAll, describe, expect, test } from "vitest";
import { MAX_LIST_ITEM_CHARS, MAX_SUGGESTION_CHARS, MAX_SUGGESTION_LINES, PROSE_LIMITS } from "../src/constants.ts";
import type { HunkSummary } from "../src/llm/synthesizer.ts";
import { mergeArtifact } from "../src/merge.ts";
import { type HumanizeContext, humanizeArtifact } from "../src/verifier/humanize.ts";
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

function verify(llm: LlmOutput, mermaid: MermaidEvaluator = keepAll, hunkSummaries: HunkSummary[] = []) {
  const candidate = mergeArtifact({
    llm,
    diff,
    snapshot: GATEWAY_META,
    model: "m",
    moves: [],
    upstreamCallers: [],
    hunkSummaries,
  });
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

  test("over-limit key points and breaking risks are truncated word-aware, not mid-word", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    const keyPoint = `${"word ".repeat(39)}\`src/alpha.ts\` and more words padding well beyond the two hundred character key point limit now`;
    expect(keyPoint.length).toBeGreaterThanOrEqual(260);
    const risk = "word ".repeat(60).trim();
    expect(risk.length).toBeGreaterThan(MAX_LIST_ITEM_CHARS);
    llm.overview.key_points = [keyPoint];
    llm.overview.breaking_risks = [risk];
    const { artifact, report } = await verify(llm);

    const kp = (artifact.overview.key_points ?? [])[0] ?? "";
    expect(kp.length).toBeLessThanOrEqual(PROSE_LIMITS.keyPoint);
    expect(kp.endsWith("…")).toBe(true);
    expect(kp.replace(/…$/, "").trimEnd()).toMatch(/\w$/);
    expect(kp.includes("`src/alpha.ts`") || !kp.includes("src/alpha")).toBe(true);
    expect(report.truncatedFields).toContain("overview.key_points");

    const br = (artifact.overview.blast_radius.breaking_risks ?? [])[0] ?? "";
    expect(br.length).toBeLessThanOrEqual(MAX_LIST_ITEM_CHARS);
    expect(br.endsWith("…")).toBe(true);
    expect(br.replace(/…$/, "").trimEnd()).toMatch(/\w$/);
    expect(report.truncatedFields).toContain("overview.breaking_risks");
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

const AUTH = "h_7e49996fa0d9"; // src/middleware/auth.ts
const GEN_LOCK2 = "h_22aaa7c327ab"; // generated lockfile

describe("Stage D step 1/4: backfill from hunkSummaries", () => {
  test("fills a null note and complexity on an LLM layer ref and records the hunk", async () => {
    const llm = baseLlm();
    llm.layers = [layer({ hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }] })];
    const summaries: HunkSummary[] = [{ hunk_id: POLICY, summary: "Backfilled note.", complexity: "high" }];
    const { artifact, report } = await verify(llm, keepAll, summaries);
    const ref = artifact.layers.flatMap((l) => l.hunks).find((h) => h.hunk_id === POLICY);
    expect(ref?.note).toBe("Backfilled note.");
    expect(ref?.complexity).toBe("high");
    expect(report.backfilledNoteHunkIds).toContain(POLICY);
  });

  test("never backfills the generated layer", async () => {
    const llm = baseLlm();
    llm.layers = [layer({ hunks: [{ hunk_id: POLICY, note: "n", focus_lines: null }] })];
    const summaries: HunkSummary[] = [{ hunk_id: GEN_LOCK2, summary: "should not apply", complexity: "high" }];
    const { artifact } = await verify(llm, keepAll, summaries);
    const gen = artifact.layers.find((l) => l.id === "layer-generated");
    const ref = gen?.hunks.find((h) => h.hunk_id === GEN_LOCK2);
    expect(ref).toBeDefined();
    expect(ref?.note).toBeUndefined();
    expect(ref?.complexity).toBeUndefined();
  });
});

describe("Stage D step 10a: depends_on", () => {
  test("remaps a reserved-renamed id (original wins), drops self/forward/unknown and records them", async () => {
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "C", intent: "i" }];
    llm.layers = [
      layer({ id: "layer-generated", order: 1, hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }] }),
      layer({
        id: "L2",
        order: 2,
        hunks: [{ hunk_id: STORE, note: null, focus_lines: null }],
        depends_on: ["layer-generated", "L2", "L3-forward", "ghost"],
      }),
      layer({ id: "L3-forward", order: 3, hunks: [{ hunk_id: AUTH, note: null, focus_lines: null }] }),
    ];
    const { artifact, report } = await verify(llm);
    const b = artifact.layers.find((l) => l.id === "L2");
    expect(b?.depends_on).toEqual(["layer-llm-1"]);
    expect(report.droppedDependsOn).toEqual(expect.arrayContaining(["L2->L2", "L2->L3-forward", "L2->ghost"]));
    expect(report.droppedDependsOn).not.toContain("L2->layer-generated");
  });

  test("finding 11: a duplicate depends_on reference is deduplicated and recorded", async () => {
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "C", intent: "i" }];
    llm.layers = [
      layer({ id: "L1", order: 1, hunks: [{ hunk_id: POLICY, note: null, focus_lines: null }] }),
      layer({
        id: "L2",
        order: 2,
        hunks: [{ hunk_id: STORE, note: null, focus_lines: null }],
        depends_on: ["L1", "L1"],
      }),
    ];
    const { artifact, report } = await verify(llm);
    expect(artifact.layers.find((l) => l.id === "L2")?.depends_on).toEqual(["L1"]);
    expect(report.droppedDependsOn).toContain("L2->L1");
  });
});

describe("Stage D step 1: joint quote guard", () => {
  function fiveQuoted(): string[] {
    return [
      ...new Set(
        [...diff.manifest.values()]
          .flatMap((h) => h.lines.map((l) => l.content.trim()))
          .filter((l) => l.length >= 12 && !l.includes("  ")),
      ),
    ].slice(0, 5);
  }

  test("summary + key points sharing one budget keep at most 3 quoted lines total and carry the marker", async () => {
    const q = fiveQuoted();
    expect(q).toHaveLength(5);
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.overview.summary = `${q[0]}\n${q[1]}`;
    llm.overview.key_points = [q[2] as string, q[3] as string, q[4] as string];
    const { artifact } = await verify(llm);
    const haystack = `${artifact.overview.summary ?? ""}\n${(artifact.overview.key_points ?? []).join("\n")}`;
    const kept = q.filter((line) => haystack.includes(line)).length;
    expect(kept).toBeLessThanOrEqual(3);
    expect(artifact.overview.summary ?? "").toContain("[quoted code removed]");
  });

  test("NEGATIVE CONTROL: per-item guarding would keep all 5 quoted lines", async () => {
    const q = fiveQuoted();
    const quoteSet = new Set([...diff.manifest.values()].flatMap((h) => h.lines.map((l) => l.content.trim())));
    // Guard each field on its own QUOTE_MAX_LINES budget instead of jointly.
    const perItem = [q[0], q[1], q[2], q[3], q[4]].map((line) => (quoteSet.has(line as string) ? line : ""));
    const kept = perItem.filter((l) => l !== "").length;
    expect(kept).toBe(5);
  });
});

describe("Stage D step 5a: calibrate drops self-refuted findings", () => {
  const selfRefuted: Array<[string, string]> = [
    ["correctness affirmed", "There is a subtle path here. The code is correct."],
    ["no bug", "Looks risky at first. There is no bug here."],
    ["no change needed", "Reviewed the branch. No change is needed."],
    ["works as intended", "The flag flips twice. It works as intended."],
    ["can be ignored", "Noted the ordering. This finding can be ignored."],
    ["false positive", "The scanner flagged it. This is a false positive."],
    ["clause-final affirmation", "Reviewed the branch. This is expected."],
    ["chained affirmation", "Checked the path. The behaviour is correct and intended."],
  ];
  for (const [name, explanation] of selfRefuted) {
    test(`drops a self-refuted finding (${name})`, async () => {
      const llm = baseLlm();
      llm.layers = [layer({})];
      llm.findings = [finding({ id: "F-self", explanation })];
      const { artifact, report } = await verify(llm);
      expect(report.refutedFindingIds).toContain("F-self");
      expect(artifact.findings.some((f) => f.id === "F-self")).toBe(false);
    });
  }
});

describe("Stage D step 5a: calibrate drops stale-claim findings", () => {
  const stale: Array<[string, string, string]> = [
    ["version does not exist", ".github/workflows/ci.yml", "actions/checkout@v7 does not exist."],
    ["non-existent version", "package.json", "This pins a non-existent version of the tool."],
    ["latest release is", "action.yml", "The latest release is v4, not v7."],
    ["package does not exist", "package.json", "The package does not exist."],
    ["action does not exist", ".github/workflows/ci.yml", "The action does not exist."],
  ];
  for (const [name, file, explanation] of stale) {
    test(`drops a stale-claim finding (${name})`, async () => {
      const llm = baseLlm();
      llm.layers = [layer({})];
      llm.findings = [
        finding({ id: "F-stale", explanation, location: { file, start_line: 1, end_line: 1, side: "RIGHT" } }),
      ];
      const { report } = await verify(llm);
      expect(report.staleClaimFindingIds).toContain("F-stale");
    });
  }
});

describe("Stage D step 5a: calibrate keeps negative controls", () => {
  const selfKept = [
    "The old code was correct but the new branch never resets the window.",
    "If the cache is cold there is no issue; otherwise the counter overflows.",
    "There is no regression test for this path.",
    "The error returned by flush may be ignored, so writes are lost silently.",
    "Once the lock is held the code is safe.",
    "With this fix the behaviour is correct.",
    "This is expected to throw an error, bypassing cleanup.",
    "It is expected to return null here, which crashes the caller.",
  ];
  for (const explanation of selfKept) {
    test(`keeps: ${explanation.slice(0, 40)}`, async () => {
      const llm = baseLlm();
      llm.layers = [layer({})];
      llm.findings = [finding({ id: "F-keep", explanation })];
      const { report } = await verify(llm);
      expect(report.refutedFindingIds).not.toContain("F-keep");
    });
  }

  const staleKept: Array<[string, string, string]> = [
    ["version crash", "src/version.ts", "An invalid version string crashes parseVersion."],
    ["semver throws", "src/release.ts", "The tag is not a valid semver string, so parse() throws."],
    ["field unavailable", "src/config.ts", "The version field is not available when config omits it."],
    ["pins checkout", ".github/workflows/ci.yml", "Pins actions/checkout@v7, which reads the token."],
    ["file does not exist", "package.json", "The file does not exist."],
    ["function does not exist", "package.json", "The function does not exist."],
    ["build dir does not exist", "package.json", "The build directory does not exist."],
    ["ordinary version defect", "package.json", "The version 1.2.3 is pinned and has a known CVE."],
  ];
  for (const [name, file, explanation] of staleKept) {
    test(`keeps stale negative control (${name})`, async () => {
      const llm = baseLlm();
      llm.layers = [layer({})];
      llm.findings = [
        finding({ id: "F-keep", explanation, location: { file, start_line: 1, end_line: 1, side: "RIGHT" } }),
      ];
      const { report } = await verify(llm);
      expect(report.staleClaimFindingIds).not.toContain("F-keep");
    });
  }

  test("a src/app.ts finding naming uses: with an unreleased version is a stale claim", async () => {
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.findings = [
      finding({
        id: "F-app",
        title: "Bump uses: actions/setup-node@v9",
        explanation: "Version v9 has not been released yet.",
        location: { file: "src/app.ts", start_line: 1, end_line: 1, side: "RIGHT" },
      }),
    ];
    const { report } = await verify(llm);
    expect(report.staleClaimFindingIds).toContain("F-app");
  });
});

describe("Stage D: gateway findings survive, the self-refuted one is dropped", () => {
  test("keeps both real gateway findings and drops f-correct", async () => {
    const gatewayLlm = JSON.parse(await readFile(fixturePath("gateway.llm-output.json"), "utf8")) as LlmOutput;
    const { artifact, report } = await verify(gatewayLlm, realMermaid);
    const ids = artifact.findings.map((f) => f.id).sort();
    expect(ids).toEqual(["f-burst", "f-default"]);
    expect(report.refutedFindingIds).toContain("f-correct");
  });
});

describe("Stage D step 8: sequence link directive is nulled", () => {
  test("a sequence diagram with a link directive is dropped", async () => {
    const llm = baseLlm();
    llm.layers = [
      layer({
        diagram: {
          type: "sequence",
          title: "Flow",
          mermaid: "sequenceDiagram\n  A->>B: x\n  link A: Docs @ https://x",
          node_links: [],
        },
      }),
    ];
    const { artifact } = await verify(llm, realMermaid);
    expect(artifact.layers[0]?.diagram).toBeNull();
  });
});

// ---- Direct humanize unit tests ----
function emptyReport(): VerifierReport {
  return {
    purgedHunkIds: [],
    droppedLayerIds: [],
    repointedFindingIds: [],
    droppedFindingIds: [],
    clampedFindingIds: [],
    nulledDiagramLayerIds: [],
    fallbackHunkIds: [],
    renamedIds: [],
    truncatedFields: [],
    droppedSuggestionIds: [],
    quotedCodeRemovedFields: [],
    refutedFindingIds: [],
    staleClaimFindingIds: [],
    humanizedFields: [],
    droppedDependsOn: [],
    backfilledNoteHunkIds: [],
  };
}

function mkHunk(id: string, path: string, newStart: number, newLines: number): ParsedHunk {
  return { id, path, coords: { path, oldStart: 1, oldLines: 1, newStart, newLines } } as unknown as ParsedHunk;
}

interface ArtifactParts {
  headline?: string;
  narrative?: string;
  summary?: string;
  keyPoints?: string[];
  breakingRisks?: string[];
  layers?: Array<{ title?: string; rationale?: string; note?: string; diagramTitle?: string }>;
  findings?: Array<{ id: string; title: string; explanation?: string }>;
  cohorts?: Array<{ id: string; title: string; intent?: string }>;
}

function mkArtifact(p: ArtifactParts): ChangeStackArtifactV1 {
  const layers = (p.layers ?? []).map((l, i) => ({
    id: `L${i}`,
    cohort_id: "c",
    order: i + 1,
    title: l.title ?? "Title",
    rationale: l.rationale ?? "rationale",
    risk: "low",
    is_fallback: false,
    diagram:
      l.diagramTitle === undefined
        ? null
        : { type: "flowchart", title: l.diagramTitle, mermaid: "flowchart TD\n A-->B", node_links: {} },
    hunks: [{ hunk_id: "h_000000000001", file: "f", note: l.note }],
  }));
  return {
    schema_version: "1.0",
    snapshot: {} as ChangeStackArtifactV1["snapshot"],
    overview: {
      headline: p.headline ?? "Headline",
      narrative: p.narrative ?? "",
      summary: p.summary ?? "",
      key_points: p.keyPoints ?? [],
      risk_level: "low",
      blast_radius: { affected_modules: [], upstream_callers: [], breaking_risks: p.breakingRisks ?? [] },
    },
    cohorts: (p.cohorts ?? []).map((c, i) => ({
      id: c.id,
      order: i + 1,
      title: c.title,
      intent: c.intent ?? "intent",
    })),
    layers: layers as unknown as ChangeStackArtifactV1["layers"],
    findings: (p.findings ?? []).map((f) => ({
      id: f.id,
      severity: "minor",
      category: "correctness",
      title: f.title,
      explanation: f.explanation ?? "explanation",
      location: { file: "f", start_line: 1, end_line: 1, side: "RIGHT" },
      layer_id: "L0",
    })) as unknown as ChangeStackArtifactV1["findings"],
    semantic_moves: [],
  };
}

function runHumanize(
  artifact: ChangeStackArtifactV1,
  ctx: Partial<HumanizeContext> & { manifest: Map<string, ParsedHunk> },
) {
  const report = emptyReport();
  humanizeArtifact(artifact, {
    manifest: ctx.manifest,
    moves: ctx.moves ?? [],
    layerIdRemap: ctx.layerIdRemap ?? new Map(),
    findingIdRemap: ctx.findingIdRemap ?? new Map(),
    cohortIdRemap: ctx.cohortIdRemap ?? new Map(),
    finalLayerOrderById: ctx.finalLayerOrderById ?? new Map(),
    finalFindingIds: ctx.finalFindingIds ?? new Set(),
    finalCohortIds: ctx.finalCohortIds ?? new Set(),
    quoteLines: ctx.quoteLines ?? new Set(),
    report,
  });
  return report;
}

describe("Stage D step 10b: humanize", () => {
  test("a hunk id becomes its label", () => {
    const manifest = new Map([["h_aaaaaaaaaaaa", mkHunk("h_aaaaaaaaaaaa", "src/app.ts", 10, 3)]]);
    const art = mkArtifact({ layers: [{ rationale: "Touches h_aaaaaaaaaaaa in the handler." }] });
    runHumanize(art, { manifest });
    expect(art.layers[0]?.rationale).toBe("Touches src/app.ts lines 10-12 in the handler.");
  });

  test("a layer id is replaced with and without the layer prefix", () => {
    const art = mkArtifact({ layers: [{ rationale: "builds on l2" }, { rationale: "see l2 and layer l2" }] });
    runHumanize(art, {
      manifest: new Map(),
      layerIdRemap: new Map([["l2", "l2"]]),
      finalLayerOrderById: new Map([["l2", 1]]),
    });
    expect(art.layers[1]?.rationale).toBe("see layer 1 and layer 1");
  });

  test("a prefixed id is replaced only after the layer prefix", () => {
    const art = mkArtifact({ layers: [{ rationale: "uses llm-store and layer llm-store" }] });
    runHumanize(art, {
      manifest: new Map(),
      layerIdRemap: new Map([["llm-store", "llm-store"]]),
      finalLayerOrderById: new Map([["llm-store", 1]]),
    });
    expect(art.layers[0]?.rationale).toBe("uses llm-store and layer 1");
  });

  test("the unshaped id core is left alone", () => {
    const art = mkArtifact({ layers: [{ rationale: "the core module" }] });
    runHumanize(art, {
      manifest: new Map(),
      layerIdRemap: new Map([["core", "core"]]),
      finalLayerOrderById: new Map([["core", 1]]),
    });
    expect(art.layers[0]?.rationale).toBe("the core module");
  });

  test("path-embedded ids are untouched (sequential-rewrite negative control)", () => {
    const moves: SemanticMove[] = [
      {
        id: "m1",
        from: { file: "a.ts", start_line: 1, end_line: 2, side: "LEFT" },
        to: { file: "b.ts", start_line: 1, end_line: 2, side: "RIGHT" },
        similarity: 0.9,
        token_edits: 1,
        summary: "s",
        covered_hunk_ids: ["h_000000000001"],
      },
    ];
    const art = mkArtifact({ layers: [{ rationale: "edits src/layer-core/x.ts and src/m1/x.ts" }] });
    runHumanize(art, {
      manifest: new Map(),
      moves,
      layerIdRemap: new Map([["layer-core", "layer-core"]]),
      finalLayerOrderById: new Map([["layer-core", 1]]),
    });
    expect(art.layers[0]?.rationale).toBe("edits src/layer-core/x.ts and src/m1/x.ts");
  });

  test("a label inserted for a hunk whose path contains a move id is not rewritten again", () => {
    const manifest = new Map([["h_bbbbbbbbbbbb", mkHunk("h_bbbbbbbbbbbb", "src/m1/x.ts", 5, 2)]]);
    const moves: SemanticMove[] = [
      {
        id: "m1",
        from: { file: "a.ts", start_line: 1, end_line: 2, side: "LEFT" },
        to: { file: "b.ts", start_line: 1, end_line: 2, side: "RIGHT" },
        similarity: 0.9,
        token_edits: 1,
        summary: "s",
        covered_hunk_ids: ["h_bbbbbbbbbbbb"],
      },
    ];
    const art = mkArtifact({ layers: [{ rationale: "see h_bbbbbbbbbbbb now" }] });
    runHumanize(art, { manifest, moves });
    expect(art.layers[0]?.rationale).toBe("see src/m1/x.ts lines 5-6 now");
  });

  test("__init__ survives and **bold** is stripped", () => {
    const art = mkArtifact({ layers: [{ rationale: "call __init__ and **bold** text" }] });
    runHumanize(art, { manifest: new Map() });
    expect(art.layers[0]?.rationale).toBe("call __init__ and bold text");
  });

  test("a code span of only an id is replaced; a hunk id inside a longer span keeps backticks", () => {
    const manifest = new Map([["h_cccccccccccc", mkHunk("h_cccccccccccc", "src/x.ts", 3, 1)]]);
    const art = mkArtifact({ layers: [{ rationale: "ref `h_cccccccccccc` and `arr[h_cccccccccccc]`" }] });
    runHumanize(art, { manifest });
    expect(art.layers[0]?.rationale).toBe("ref src/x.ts line 3 and `arr[src/x.ts line 3]`");
  });

  test("finding and cohort ids become quoted titles", () => {
    const art = mkArtifact({
      layers: [{ rationale: "see finding F1 and cohort C1" }],
      findings: [{ id: "F1", title: "Null deref" }],
      cohorts: [{ id: "C1", title: "Auth" }],
    });
    runHumanize(art, {
      manifest: new Map(),
      findingIdRemap: new Map([["F1", "F1"]]),
      finalFindingIds: new Set(["F1"]),
      cohortIdRemap: new Map([["C1", "C1"]]),
      finalCohortIds: new Set(["C1"]),
    });
    expect(art.layers[0]?.rationale).toBe('see the "Null deref" finding and the "Auth" group');
  });

  test("re-truncation keeps the prose limit and records the field", () => {
    const art = mkArtifact({ layers: [{ title: "x".repeat(200) }] });
    const report = runHumanize(art, { manifest: new Map() });
    expect((art.layers[0]?.title ?? "").length).toBeLessThanOrEqual(PROSE_LIMITS.layerTitle);
    expect(report.humanizedFields).toContain("layers[0].title");
  });

  test("a label at a sentence start is capitalised, but a path label is not", () => {
    const manifest = new Map([["h_dddddddddddd", mkHunk("h_dddddddddddd", "src/y.ts", 2, 1)]]);
    const art = mkArtifact({
      layers: [{ rationale: "Fixed. layer l2 handles it." }, { rationale: "Done. h_dddddddddddd changed." }],
    });
    runHumanize(art, {
      manifest,
      layerIdRemap: new Map([["l2", "l2"]]),
      finalLayerOrderById: new Map([["l2", 1]]),
    });
    expect(art.layers[0]?.rationale).toBe("Fixed. Layer 1 handles it.");
    expect(art.layers[1]?.rationale).toBe("Done. src/y.ts line 2 changed.");
  });

  test("narrative composition with a summary appends bullets", () => {
    const art = mkArtifact({ summary: "First sentence. Second sentence.", keyPoints: ["Point one", "Point two"] });
    runHumanize(art, { manifest: new Map() });
    expect(art.overview.narrative).toBe("First sentence. Second sentence.\n• Point one\n• Point two");
    expect(art.overview.summary).toBe("First sentence. Second sentence.");
    expect(art.overview.key_points).toEqual(["Point one", "Point two"]);
  });

  test("narrative composition without a summary falls back to the model narrative plus bullets", () => {
    const art = mkArtifact({ summary: "", narrative: "Model narrative here.", keyPoints: ["Only point"] });
    runHumanize(art, { manifest: new Map() });
    expect(art.overview.narrative).toBe("Model narrative here.\n• Only point");
    expect(art.overview.summary).toBeUndefined();
  });
});

function manifestQuotedLines(n: number): string[] {
  const all = [
    ...new Set(
      [...diff.manifest.values()]
        .flatMap((h) => h.lines.map((l) => l.content.trim()))
        .filter((l) => l.length >= 12 && !l.includes("  ")),
    ),
  ];
  const chosen: string[] = [];
  for (const line of all) {
    if (chosen.some((c) => c.includes(line) || line.includes(c))) continue;
    chosen.push(line);
    if (chosen.length === n) break;
  }
  return chosen;
}

function maximalPresent(text: string, lines: string[]): number {
  const present = lines.filter((l) => text.includes(l));
  return present.filter((l) => !present.some((o) => o !== l && o.includes(l))).length;
}

describe("Stage D step 10b: humanize quote-guard and limit fixes", () => {
  test("finding 1: a multi-line field stays within its limit after the guard, keeping the marker", () => {
    const lines = ["const a000 = 11", "const b111 = 22", "const c222 = 33", "const d333 = 44"];
    const quoteLines = new Set(lines);
    const rationale = `${lines.join("\n")}\n${"x".repeat(560)}`;
    const art = mkArtifact({ layers: [{ rationale }] });
    runHumanize(art, { manifest: new Map(), quoteLines });
    const out = art.layers[0]?.rationale ?? "";
    expect(out.length).toBeLessThanOrEqual(STRING_LIMITS["layers[].rationale"]);
    expect(out).toContain("[quoted code removed]");
  });

  test("finding 3: key_points and narrative bullets use the same jointly guarded points", () => {
    const q = ["const q111 = 11", "const q222 = 22", "const q333 = 33", "const q444 = 44"];
    const quoteLines = new Set(q);
    const art = mkArtifact({ summary: "", narrative: q.slice(0, 3).join("\n"), keyPoints: [q[3] as string] });
    runHumanize(art, { manifest: new Map(), quoteLines });
    const bullets = art.overview.narrative.split("\n• ").slice(1);
    expect(art.overview.key_points ?? []).toEqual(bullets);
    expect((art.overview.key_points ?? []).some((p) => p.includes(q[3] as string))).toBe(false);
    expect(bullets.some((b) => b.includes(q[3] as string))).toBe(false);
  });

  test("finding 4: the joint guard marks the summary when it drops quoted key points", () => {
    const q = ["const w111 = 11", "const w222 = 22", "const w333 = 33", "const w444 = 44"];
    const quoteLines = new Set(q);
    const art = mkArtifact({ summary: "", keyPoints: q.map((l) => `- ${l}`) });
    runHumanize(art, { manifest: new Map(), quoteLines });
    expect(`${art.overview.summary ?? ""}${art.overview.narrative}`).toContain("[quoted code removed]");
  });

  test("finding 5: whitespace inside labels and code spans is preserved through collapse", () => {
    const manifest = new Map([["h_eeeeeeeeeeee", mkHunk("h_eeeeeeeeeeee", "src/my  file.ts", 5, 2)]]);
    const art = mkArtifact({ layers: [{ note: "see h_eeeeeeeeeeee and `a  b` end" }] });
    runHumanize(art, { manifest });
    const note = art.layers[0]?.hunks[0]?.note ?? "";
    expect(note).toContain("src/my  file.ts lines 5-6");
    expect(note).toContain("`a  b`");
  });
});

describe("Stage D step 10b: emphasis-hidden quoted lines via verifyArtifact", () => {
  test("finding 2: the summary guard runs on de-emphasised lines before collapsing", async () => {
    const q = manifestQuotedLines(4);
    expect(q).toHaveLength(4);
    const llm = baseLlm();
    llm.layers = [layer({})];
    llm.overview.summary = q.map((l) => `**${l}**`).join("\n");
    llm.overview.key_points = [];
    const { artifact } = await verify(llm);
    const text = `${artifact.overview.summary ?? ""}\n${artifact.overview.narrative}`;
    expect(maximalPresent(text, q)).toBeLessThanOrEqual(3);
    expect(artifact.overview.summary ?? "").toContain("[quoted code removed]");
  });

  test("finding 2: a note guard runs on de-emphasised lines before collapsing", async () => {
    const q = manifestQuotedLines(4);
    const llm = baseLlm();
    llm.layers = [
      layer({ hunks: [{ hunk_id: POLICY, note: q.map((l) => `**${l}**`).join("\n"), focus_lines: null }] }),
    ];
    const { artifact } = await verify(llm);
    const note = artifact.layers.flatMap((l) => l.hunks).find((h) => h.hunk_id === POLICY)?.note ?? "";
    expect(maximalPresent(note, q)).toBeLessThanOrEqual(3);
  });
});

describe("Stage D step 10b: composed narrative truncation", () => {
  test("a long model narrative that fits on its own is kept whole before the bullets", () => {
    const body = Array(396).fill("word").join(" ");
    expect(body.length).toBeGreaterThan(1500);
    expect(body.length).toBeLessThan(STRING_LIMITS["overview.narrative"]);
    const point = Array(40).fill("word").join(" ");
    const art = mkArtifact({ summary: "", narrative: body, keyPoints: [point, point, point, point, point] });
    runHumanize(art, { manifest: new Map() });
    const narrative = art.overview.narrative;
    expect(narrative.startsWith(body)).toBe(true);
    expect(narrative.length).toBeLessThanOrEqual(STRING_LIMITS["overview.narrative"]);
    expect(narrative.endsWith("…")).toBe(true);
    expect(narrative.replace(/…$/, "").trimEnd().endsWith("word")).toBe(true);
  });

  test("the final narrative cut does not split a humanized label inside a bullet", () => {
    const body = Array(396).fill("word").join(" ");
    const hunkId = "h_abcabcabcabc";
    const label = "src/some/really/long/path/name.ts lines 10-20";
    const manifest = new Map([[hunkId, mkHunk(hunkId, "src/some/really/long/path/name.ts", 10, 11)]]);
    const art = mkArtifact({ summary: "", narrative: body, keyPoints: [hunkId] });
    runHumanize(art, { manifest });
    const narrative = art.overview.narrative;
    expect(narrative.length).toBeLessThanOrEqual(STRING_LIMITS["overview.narrative"]);
    expect(narrative.includes(label) || !narrative.includes("src/some/really/long/path")).toBe(true);
  });

  test("appending the quoted-code marker keeps a trailing summary label intact or omitted", () => {
    const hunkId = "h_defdefdefdef";
    const label = "src/pay.ts lines 5-9";
    const manifest = new Map([[hunkId, mkHunk(hunkId, "src/pay.ts", 5, 5)]]);
    const filler = Array(94).fill("word").join(" ");
    expect(filler.length).toBeGreaterThan(PROSE_LIMITS.summary - 80);
    const quoted = ["const q0 = 000", "const q1 = 111", "const q2 = 222", "const q3 = 333"];
    const art = mkArtifact({ summary: `${filler} ${hunkId}`, keyPoints: quoted });
    runHumanize(art, { manifest, quoteLines: new Set(quoted) });
    const summary = art.overview.summary ?? "";
    expect(summary.length).toBeLessThanOrEqual(PROSE_LIMITS.summary);
    expect(summary).toContain("[quoted code removed]");
    expect(summary.includes(label) || !summary.includes("src/pay.ts")).toBe(true);
  });
});

describe("Stage D step 10b: humanize performance", () => {
  test("finding 9: humanizing 8000 hunk notes over an 8000-hunk manifest stays well under 10s", () => {
    const manifest = new Map<string, ParsedHunk>();
    const ids: string[] = [];
    for (let i = 0; i < 8000; i++) {
      const id = `h_${i.toString(16).padStart(12, "0")}`;
      ids.push(id);
      manifest.set(id, mkHunk(id, `src/file${i}.ts`, (i % 50) + 1, 2));
    }
    const hunks = ids.map((id, i) => ({
      hunk_id: id,
      file: `src/file${i}.ts`,
      note: `updates ${id} alongside ${ids[(i + 1) % ids.length]}`,
    }));
    const artifact = {
      schema_version: "1.0",
      snapshot: {},
      overview: {
        headline: "H",
        narrative: "",
        summary: "",
        key_points: [],
        risk_level: "low",
        blast_radius: { affected_modules: [], upstream_callers: [], breaking_risks: [] },
      },
      cohorts: [],
      layers: [
        {
          id: "L0",
          cohort_id: "c",
          order: 1,
          title: "T",
          rationale: "r",
          risk: "low",
          is_fallback: false,
          diagram: null,
          hunks,
        },
      ],
      findings: [],
      semantic_moves: [],
    } as unknown as ChangeStackArtifactV1;
    const start = Date.now();
    runHumanize(artifact, { manifest, finalLayerOrderById: new Map([["L0", 1]]) });
    expect(Date.now() - start).toBeLessThan(10_000);
    expect(artifact.layers[0]?.hunks[0]?.note).toContain("src/file0.ts");
  });
});

function manyHunkDiff(n: number): string {
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const f = `src/f${i}.ts`;
    parts.push(
      `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n@@ -1,2 +1,3 @@ function run${i}\n ctx${i}\n-old ${i}\n+new ${i}\n+extra ${i}`,
    );
  }
  return `${parts.join("\n")}\n`;
}

describe("Stage D step 3a: layer-count guard", () => {
  test("more than ten layers are merged down to at most seven, preserving order and coverage", async () => {
    const n = 14;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    expect(ids).toHaveLength(n);

    const highRisk = new Set([3, 9]);
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: "c1",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: highRisk.has(i) ? "high" : "low",
      diagram: null,
      hunks: [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];

    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact, report } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: keepAll });

    expect(artifact.layers.length).toBeLessThanOrEqual(7);
    expect(artifact.layers.every((l) => !l.is_fallback)).toBe(true);
    expect(report.droppedLayerIds).toHaveLength(n - artifact.layers.length);

    const flattened = artifact.layers.flatMap((l) => l.hunks.map((h) => h.hunk_id));
    expect(flattened).toEqual(ids);
  });

  test("findings and depends_on are remapped to the exact surviving layer after a merge", async () => {
    const n = 11;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: "c1",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: "low",
      diagram: null,
      depends_on: i === 1 || i === 5 ? ["L0"] : null,
      hunks: [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];
    llm.findings = [
      finding({ id: "F1", layer_id: "L3", location: { file: "src/f3.ts", start_line: 2, end_line: 2, side: "RIGHT" } }),
    ];
    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact, report } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: keepAll });

    expect(artifact.layers.map((l) => l.id)).toEqual(["L0", "L5", "L6", "L7", "L8", "L9", "L10"]);
    expect(report.droppedLayerIds).toEqual(["L1", "L2", "L3", "L4"]);
    expect(artifact.findings).toHaveLength(1);
    expect(artifact.findings[0]?.layer_id).toBe("L0");
    expect(artifact.layers.find((l) => l.id === "L5")?.depends_on).toEqual(["L0"]);
    expect(report.droppedDependsOn).toContain("L0->L0");
    expect(artifact.layers.find((l) => l.id === "L0")?.depends_on).toBeUndefined();
  });

  test("layers are only merged within a shared cohort", async () => {
    const n = 12;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    const llm = baseLlm();
    llm.cohorts = [
      { id: "cA", order: 1, title: "A", intent: "intent" },
      { id: "cB", order: 2, title: "B", intent: "intent" },
    ];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: i < 6 ? "cA" : "cB",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: "low",
      diagram: null,
      hunks: [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];
    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: keepAll });
    expect(artifact.layers.length).toBeLessThanOrEqual(7);
    expect(artifact.layers.flatMap((l) => l.hunks.map((h) => h.hunk_id))).toEqual(ids);
    const cohortsUsed = new Set(artifact.layers.filter((l) => !l.is_fallback).map((l) => l.cohort_id));
    expect(cohortsUsed).toEqual(new Set(["cA", "cB"]));
  });

  test("a note on a merged duplicate hunk reference is folded into the survivor", async () => {
    const n = 11;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: "c1",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: "low",
      diagram: null,
      hunks:
        i === 1
          ? [
              { hunk_id: ids[1] as string, note: null, focus_lines: null },
              { hunk_id: ids[0] as string, note: "Shared hunk zero note.", focus_lines: null },
            ]
          : [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];
    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: keepAll });
    const zero = artifact.layers.flatMap((l) => l.hunks).find((h) => h.hunk_id === ids[0]);
    expect(zero?.note).toContain("Shared hunk zero note");
  });

  test("an empty earlier note loses to a non-empty later note on merge", async () => {
    const n = 11;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: "c1",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: "low",
      diagram: null,
      hunks:
        i === 0
          ? [{ hunk_id: ids[0] as string, note: "   ", focus_lines: null }]
          : i === 1
            ? [
                { hunk_id: ids[1] as string, note: null, focus_lines: null },
                { hunk_id: ids[0] as string, note: "Real note for hunk zero.", focus_lines: null },
              ]
            : [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];
    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: keepAll });
    const zero = artifact.layers.flatMap((l) => l.hunks).find((h) => h.hunk_id === ids[0]);
    expect(zero?.note).toContain("Real note for hunk zero");
  });

  test("a merged layer keeps a later valid diagram over an earlier invalid one", async () => {
    const n = 11;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    const invalidSrc = "flowchart TD\n BADBADBAD";
    const validSrc = "flowchart TD\n A-->B";
    const diagram = (src: string) => ({ type: "flowchart" as const, title: "Flow", mermaid: src, node_links: [] });
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: "c1",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: "low",
      diagram: i === 0 ? diagram(invalidSrc) : i === 1 ? diagram(validSrc) : null,
      hunks: [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];
    const selective: MermaidEvaluator = {
      async evaluate(d) {
        return d.mermaid !== invalidSrc;
      },
    };
    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: selective });
    const l0 = artifact.layers.find((l) => l.id === "L0");
    expect(l0?.diagram?.mermaid).toBe(validSrc);
  });

  test("ten or fewer layers are left untouched", async () => {
    const n = 9;
    const bigDiff = await parseUnifiedDiff(manyHunkDiff(n));
    const ids = [...bigDiff.manifest.keys()];
    const llm = baseLlm();
    llm.cohorts = [{ id: "c1", order: 1, title: "Cohort", intent: "intent" }];
    llm.layers = ids.map((id, i) => ({
      id: `L${i}`,
      cohort_id: "c1",
      order: i + 1,
      title: `Layer ${i}`,
      rationale: "rationale",
      risk: "low",
      diagram: null,
      hunks: [{ hunk_id: id, note: null, focus_lines: null }],
    })) as unknown as LlmOutput["layers"];
    const candidate = mergeArtifact({
      llm,
      diff: bigDiff,
      snapshot: GATEWAY_META,
      model: "m",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact, report } = await verifyArtifact(candidate, { diff: bigDiff, mermaid: keepAll });
    expect(artifact.layers).toHaveLength(n);
    expect(report.droppedLayerIds).toHaveLength(0);
  });
});
