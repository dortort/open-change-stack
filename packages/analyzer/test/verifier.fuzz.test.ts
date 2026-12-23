import { readFile } from "node:fs/promises";
import type { ChangeStackArtifactV1, Diagram, LlmOutput, ParsedDiff } from "@open-changestack/schema";
import { ChangeStackArtifactV1Schema, parseUnifiedDiff } from "@open-changestack/schema";
import { fixturePath, GATEWAY_META, gatewayIsLinguistGenerated } from "@open-changestack/test-support";
import { beforeAll, describe, expect, test } from "vitest";
import { mergeArtifact } from "../src/merge.ts";
import { createMermaidEvaluator, type MermaidEvaluator, verifyArtifact } from "../src/verifier.ts";

let diff: ParsedDiff;
let mermaid: MermaidEvaluator;

beforeAll(async () => {
  diff = await parseUnifiedDiff(await readFile(fixturePath("gateway.diff"), "utf8"), {
    isLinguistGenerated: gatewayIsLinguistGenerated,
  });
  mermaid = await createMermaidEvaluator();
});

function mulberry32(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HUNK_IDS = [
  "h_5d294a9d3784",
  "h_e3c6f286966c",
  "h_7e49996fa0d9",
  "h_d9f3faa7b960",
  "h_22aaa7c327ab",
  "h_9033428fa18b",
  "h_bbbfa79bcf78",
  "h_ffffffffffff",
  "H_ABC",
  "h_123",
  "",
  "client-remaining",
  "garbage",
];
const LAYER_IDS = [
  "L1",
  "L2",
  "layer-generated",
  "layer-uncategorized",
  "client-remaining",
  "cohort-other",
  "dup",
  "dup",
];
const COHORT_IDS = ["c1", "c2", "cohort-other", "ghost"];
const RISKS = ["low", "medium", "high"] as const;
const SEVERITIES = ["critical", "major", "minor"] as const;
const CATEGORIES = ["correctness", "security", "concurrency", "performance", "architecture", "merge_conflict"] as const;
const SIDES = ["LEFT", "RIGHT"] as const;
const LINES = [0, -1, 1.5, 4, 10, 9000, -5, 2];
const MERMAIDS = [
  "flowchart TD\n  A --> B",
  "sequenceDiagram\n  A->>B: x",
  "flowchart TD\n  A[<script>alert(1)</script>] --> B",
  "flowchart TD\n  A --> B\n  click A javascript:alert(1)",
  "%%{init: {'x':1}}%%\nflowchart TD\n  A --> B",
  "flowchart TD\n  A --> B\n  ```code```",
  "not a diagram at all",
];
const SAFE_MERMAIDS: Array<{ type: Diagram["type"]; mermaid: string }> = [
  { type: "state", mermaid: "stateDiagram-v2\n  state choose <<choice>>\n  [*] --> choose\n  choose --> [*]" },
  { type: "state", mermaid: "stateDiagram-v2\n  state fk <<fork>>\n  state jn <<join>>\n  [*] --> fk\n  fk --> jn" },
  { type: "flowchart", mermaid: 'flowchart TD\n  A["first<br/>second"] --> B' },
  { type: "flowchart", mermaid: 'flowchart TD\n  A["first<br>second"] --> B' },
];
const DISALLOWED_STEREOTYPE_TAGS = ["script", "style", "iframe", "svg", "img", "object", "a", "link", "base"];
const UNSAFE_NARROWING: Array<{ type: Diagram["type"]; mermaid: string }> = [
  { type: "flowchart", mermaid: "flowchart TD\n  A[<img src=x onerror=alert(1)>] --> B" },
  { type: "state", mermaid: "stateDiagram-v2\n  state s <<img src=x>>" },
  { type: "flowchart", mermaid: "flowchart TD\n  A --> B\n  </div>" },
  ...DISALLOWED_STEREOTYPE_TAGS.flatMap((tag) => [
    { type: "flowchart" as const, mermaid: `flowchart TD\n  A["<<${tag}>>"] --> B` },
    { type: "state" as const, mermaid: `stateDiagram-v2\n  state s <<${tag}>>\n  [*] --> s` },
  ]),
];
const FILES = ["src/limiter/policy.ts", "src/limiter/store.ts", "src/middleware/auth.ts", "nonexistent.ts"];
const NODE_NAMES = ["A", "B", "constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"];

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)] as T;
}

function randomLlm(rng: () => number): LlmOutput {
  const cohortCount = Math.floor(rng() * 3);
  const cohorts = Array.from({ length: cohortCount }, (_, i) => ({
    id: pick(rng, COHORT_IDS),
    order: Math.floor(rng() * 5),
    title: rng() < 0.3 ? "<script>x</script>".repeat(10) : `Cohort ${i}`,
    intent: "intent text here that is long enough",
  }));
  const layerCount = Math.floor(rng() * 6);
  const layers = Array.from({ length: layerCount }, (_, i) => {
    const hunkCount = Math.floor(rng() * 4);
    return {
      id: pick(rng, LAYER_IDS),
      cohort_id: pick(rng, COHORT_IDS),
      order: Math.floor(rng() * 7),
      title: rng() < 0.2 ? "x".repeat(300) : `Layer ${i}`,
      rationale: `rationale ${"word ".repeat(Math.floor(rng() * 40))}`,
      risk: pick(rng, RISKS),
      diagram:
        rng() < 0.25
          ? {
              type: pick(rng, ["flowchart", "sequence", "state", "er"] as const),
              title: "D",
              mermaid: pick(rng, MERMAIDS),
              node_links: [
                { node: pick(rng, NODE_NAMES), hunk_ids: [pick(rng, HUNK_IDS)] },
                { node: pick(rng, NODE_NAMES), hunk_ids: [pick(rng, HUNK_IDS)] },
              ],
            }
          : null,
      hunks: Array.from({ length: hunkCount }, () => ({
        hunk_id: pick(rng, HUNK_IDS),
        note: rng() < 0.5 ? null : "note text long enough here",
        focus_lines: rng() < 0.5 ? null : [pick(rng, LINES), pick(rng, LINES)],
      })),
    };
  });
  const findingCount = Math.floor(rng() * 4);
  const findings = Array.from({ length: findingCount }, (_, i) => ({
    id: rng() < 0.3 ? "F" : `F${i}`,
    severity: pick(rng, SEVERITIES),
    category: pick(rng, CATEGORIES),
    title: rng() < 0.3 ? "<img src=x onerror=alert(1)>" : `Finding ${i}`,
    explanation: "explanation text that is sufficiently long for the field",
    location: {
      file: pick(rng, FILES),
      start_line: pick(rng, LINES),
      end_line: pick(rng, LINES),
      side: pick(rng, SIDES),
    },
    layer_id: pick(rng, LAYER_IDS),
    suggestion_code: rng() < 0.5 ? null : "x".repeat(Math.floor(rng() * 3000)),
  }));
  return {
    overview: {
      headline: rng() < 0.3 ? "h".repeat(300) : "Headline",
      narrative: "Narrative text",
      risk_level: pick(rng, RISKS),
      affected_modules: [],
      breaking_risks: [],
    },
    cohorts,
    layers,
    findings,
  };
}

async function verify(llm: LlmOutput) {
  const candidate = mergeArtifact({ llm, diff, snapshot: GATEWAY_META, model: "m", moves: [], upstreamCallers: [] });
  return verifyArtifact(candidate, { diff, mermaid });
}

function coveredIds(artifact: ChangeStackArtifactV1): Set<string> {
  const ids = new Set<string>();
  for (const layer of artifact.layers) for (const ref of layer.hunks) ids.add(ref.hunk_id);
  return ids;
}

describe("T3: Stage D fuzzing", () => {
  test("I1: 500 seeded mutations always yield a valid artifact covering every hunk", { timeout: 120_000 }, async () => {
    const manifestIds = new Set(diff.manifest.keys());
    for (let seed = 1; seed <= 500; seed++) {
      const rng = mulberry32(seed);
      const llm = randomLlm(rng);
      const { artifact } = await verify(llm);
      expect(ChangeStackArtifactV1Schema.safeParse(artifact).success).toBe(true);
      expect(coveredIds(artifact)).toEqual(manifestIds);

      const layerIds = artifact.layers.map((l) => l.id);
      expect(new Set(layerIds).size, `duplicate layer id in seed ${seed}`).toBe(layerIds.length);
      expect(layerIds, `reserved client-remaining survived in seed ${seed}`).not.toContain("client-remaining");
      const cohortIds = artifact.cohorts.map((c) => c.id);
      expect(new Set(cohortIds).size, `duplicate cohort id in seed ${seed}`).toBe(cohortIds.length);
      const findingIds = artifact.findings.map((f) => f.id);
      expect(new Set(findingIds).size, `duplicate finding id in seed ${seed}`).toBe(findingIds.length);
    }
  });

  test("Stage D is deterministic for a fixed input", { timeout: 60_000 }, async () => {
    for (const seed of [7, 42, 99, 256]) {
      const llm = randomLlm(mulberry32(seed));
      const a = await verify(llm);
      const b = await verify(llm);
      expect(JSON.stringify(a.artifact)).toBe(JSON.stringify(b.artifact));
    }
  });

  test("unsafe Mermaid variants are all nulled", async () => {
    for (const mer of MERMAIDS.slice(2)) {
      const llm = randomLlm(mulberry32(1));
      llm.layers = [
        {
          id: "L1",
          cohort_id: "c1",
          order: 1,
          title: "T",
          rationale: "r",
          risk: "low",
          diagram: { type: "flowchart", title: "D", mermaid: mer, node_links: [] },
          hunks: [{ hunk_id: "h_5d294a9d3784", note: null, focus_lines: null }],
        },
      ];
      llm.cohorts = [{ id: "c1", order: 1, title: "C", intent: "i" }];
      const { artifact } = await verify(llm);
      const layer = artifact.layers.find((l) => l.id === "L1");
      expect(layer?.diagram, `mermaid should be nulled: ${mer}`).toBeNull();
    }
  });

  test("legitimate Mermaid constructs (state pseudo-states, <br/> labels) survive Stage D", async () => {
    for (const { type, mermaid: text } of SAFE_MERMAIDS) {
      const llm = randomLlm(mulberry32(1));
      llm.layers = [
        {
          id: "L1",
          cohort_id: "c1",
          order: 1,
          title: "T",
          rationale: "r",
          risk: "low",
          diagram: { type, title: "D", mermaid: text, node_links: [] },
          hunks: [{ hunk_id: "h_5d294a9d3784", note: null, focus_lines: null }],
        },
      ];
      llm.cohorts = [{ id: "c1", order: 1, title: "C", intent: "i" }];
      const { artifact } = await verify(llm);
      const layer = artifact.layers.find((l) => l.id === "L1");
      expect(layer?.diagram, `should be kept: ${text}`).not.toBeNull();
    }
  });

  test("the narrowed HTML check still fails closed on injection", async () => {
    for (const { type, mermaid: mer } of UNSAFE_NARROWING) {
      const llm = randomLlm(mulberry32(1));
      llm.layers = [
        {
          id: "L1",
          cohort_id: "c1",
          order: 1,
          title: "T",
          rationale: "r",
          risk: "low",
          diagram: { type, title: "D", mermaid: mer, node_links: [] },
          hunks: [{ hunk_id: "h_5d294a9d3784", note: null, focus_lines: null }],
        },
      ];
      llm.cohorts = [{ id: "c1", order: 1, title: "C", intent: "i" }];
      const { artifact } = await verify(llm);
      const layer = artifact.layers.find((l) => l.id === "L1");
      expect(layer?.diagram, `should be nulled (${type}): ${mer}`).toBeNull();
    }
  });

  test("reversed, fractional and non-positive finding lines are normalized to a valid range", async () => {
    const llm: LlmOutput = {
      overview: { headline: "h", narrative: "n", risk_level: "low", affected_modules: [], breaking_risks: [] },
      cohorts: [{ id: "c1", order: 1, title: "C", intent: "i" }],
      layers: [
        {
          id: "L1",
          cohort_id: "c1",
          order: 1,
          title: "T",
          rationale: "r",
          risk: "low",
          diagram: null,
          hunks: [{ hunk_id: "h_5d294a9d3784", note: null, focus_lines: null }],
        },
      ],
      findings: [
        {
          id: "F1",
          severity: "major",
          category: "correctness",
          title: "t",
          explanation: "e",
          location: { file: "src/limiter/policy.ts", start_line: 10.9, end_line: 4.2, side: "RIGHT" },
          layer_id: "L1",
          suggestion_code: null,
        },
      ],
    };
    const { artifact } = await verify(llm);
    const loc = artifact.findings[0]?.location;
    expect(loc).toBeDefined();
    if (loc !== undefined) {
      expect(Number.isInteger(loc.start_line)).toBe(true);
      expect(Number.isInteger(loc.end_line)).toBe(true);
      expect(loc.start_line).toBeGreaterThanOrEqual(1);
      expect(loc.start_line).toBeLessThanOrEqual(loc.end_line);
    }
  });

  test("copied source lines in an explanation are capped at three", async () => {
    const quoted = [
      ...new Set(
        [...diff.manifest.values()].flatMap((h) => h.lines.map((l) => l.content.trim())).filter((l) => l.length >= 12),
      ),
    ].slice(0, 5);
    const llm: LlmOutput = {
      overview: { headline: "h", narrative: "n", risk_level: "low", affected_modules: [], breaking_risks: [] },
      cohorts: [{ id: "c1", order: 1, title: "C", intent: "i" }],
      layers: [
        {
          id: "L1",
          cohort_id: "c1",
          order: 1,
          title: "T",
          rationale: "r",
          risk: "low",
          diagram: null,
          hunks: [{ hunk_id: "h_5d294a9d3784", note: null, focus_lines: null }],
        },
      ],
      findings: [
        {
          id: "F1",
          severity: "major",
          category: "correctness",
          title: "t",
          explanation: quoted.join("\n"),
          location: { file: "src/limiter/policy.ts", start_line: 4, end_line: 4, side: "RIGHT" },
          layer_id: "L1",
          suggestion_code: null,
        },
      ],
    };
    const { artifact, report } = await verify(llm);
    const explanation = artifact.findings[0]?.explanation ?? "";
    expect(quoted.filter((q) => explanation.includes(q)).length).toBeLessThanOrEqual(3);
    expect(report.quotedCodeRemovedFields.length).toBeGreaterThan(0);
  });
});
