import { readFile } from "node:fs/promises";
import type { ChangeStackArtifactV1, Diagram, LlmOutput, ParsedDiff } from "@open-changestack/schema";
import { ChangeStackArtifactV1Schema, hunkIdTokenRe, parseUnifiedDiff } from "@open-changestack/schema";
import {
  fixturePath,
  GATEWAY_META,
  gatewayIsLinguistGenerated,
  LegacyArtifactV1_0Schema,
} from "@open-changestack/test-support";
import { beforeAll, describe, expect, test } from "vitest";
import { PROSE_LIMITS } from "../src/constants.ts";
import { mergeArtifact } from "../src/merge.ts";
import type { HunkSummary } from "../src/llm/synthesizer.ts";
import { createMermaidEvaluator, type MermaidEvaluator, verifyArtifact } from "../src/verifier.ts";

let diff: ParsedDiff;
let mermaid: MermaidEvaluator;

beforeAll(async () => {
  diff = await parseUnifiedDiff(await readFile(fixturePath("gateway.diff"), "utf8"), {
    isLinguistGenerated: gatewayIsLinguistGenerated,
  });
  mermaid = await createMermaidEvaluator();
  quotedLines = [
    ...new Set(
      [...diff.manifest.values()].flatMap((h) => h.lines.map((l) => l.content.trim())).filter((l) => l.length >= 12),
    ),
  ];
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
const COMPLEXITIES = ["low", "medium", "high", null] as const;
const DEPENDS_POOL = ["L1", "L2", "layer-generated", "client-remaining", "dup", "ghost", "L3"];

let quotedLines: string[] = [];

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)] as T;
}

const NOISE_BITS = [
  "Refactors h_5d294a9d3784 and h_ffffffffffff here.",
  "See **bold** and __init__ and layer l1 nearby.",
  "Edits src/h_0123456789ab.ts and src/m1/x.ts paths.",
  "Inline `h_e3c6f286966c` span and `arr[h_7e49996fa0d9]` access.",
  "Mentions cohort c1, finding F0 and move m1.",
  "- a dash bullet with layer-generated reference",
  "1. a numbered bullet citing h_bbbfa79bcf78",
];

function noise(rng: () => number): string {
  const count = 1 + Math.floor(rng() * 3);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) parts.push(pick(rng, NOISE_BITS));
  return parts.join(" ");
}

function noisyKeyPoints(rng: () => number): string[] {
  const n = Math.floor(rng() * 6);
  const points = Array.from({ length: n }, () => noise(rng));
  // Occasionally overload the joint quote budget with real diff lines.
  if (rng() < 0.3 && quotedLines.length >= 3) points.push(...quotedLines.slice(0, 4));
  return points;
}

function randomLlm(rng: () => number): LlmOutput {
  const cohortCount = Math.floor(rng() * 3);
  const cohorts = Array.from({ length: cohortCount }, (_, i) => ({
    id: pick(rng, COHORT_IDS),
    order: Math.floor(rng() * 5),
    title: rng() < 0.3 ? "<script>x</script>".repeat(10) : `Cohort ${i} ${noise(rng)}`,
    intent: `intent ${noise(rng)}`,
  }));
  const layerCount = Math.floor(rng() * 6);
  const layers = Array.from({ length: layerCount }, (_, i) => {
    const hunkCount = Math.floor(rng() * 4);
    return {
      id: pick(rng, LAYER_IDS),
      cohort_id: pick(rng, COHORT_IDS),
      order: Math.floor(rng() * 7),
      title: rng() < 0.2 ? "x".repeat(300) : `Layer ${i} ${noise(rng)}`,
      rationale: `rationale ${noise(rng)} ${"word ".repeat(Math.floor(rng() * 20))}`,
      risk: pick(rng, RISKS),
      depends_on:
        rng() < 0.5 ? null : Array.from({ length: Math.floor(rng() * 5) }, () => pick(rng, DEPENDS_POOL)),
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
        note: rng() < 0.5 ? null : `note ${noise(rng)}`,
        complexity: pick(rng, COMPLEXITIES),
        focus_lines: rng() < 0.5 ? null : [pick(rng, LINES), pick(rng, LINES)],
      })),
    };
  });
  const findingCount = Math.floor(rng() * 4);
  const findings = Array.from({ length: findingCount }, (_, i) => ({
    id: rng() < 0.3 ? "F" : `F${i}`,
    severity: pick(rng, SEVERITIES),
    category: pick(rng, CATEGORIES),
    title: rng() < 0.3 ? "<img src=x onerror=alert(1)>" : `Finding ${i} ${noise(rng)}`,
    explanation: `explanation ${noise(rng)} that is long enough`,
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
      headline: rng() < 0.3 ? "h".repeat(300) : `Headline ${noise(rng)}`,
      narrative: rng() < 0.4 ? null : `Narrative ${noise(rng)}`,
      summary: rng() < 0.5 ? null : `Summary first. ${noise(rng)}`,
      key_points: rng() < 0.5 ? null : noisyKeyPoints(rng),
      risk_level: pick(rng, RISKS),
      affected_modules: [],
      breaking_risks: rng() < 0.5 ? [] : [noise(rng)],
    },
    cohorts,
    layers,
    findings,
  };
}

async function verify(llm: LlmOutput, hunkSummaries: HunkSummary[] = []) {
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

function coveredIds(artifact: ChangeStackArtifactV1): Set<string> {
  const ids = new Set<string>();
  for (const layer of artifact.layers) for (const ref of layer.hunks) ids.add(ref.hunk_id);
  return ids;
}

interface ProseField {
  value: string;
  limit: number;
}

function humanizedProse(artifact: ChangeStackArtifactV1): ProseField[] {
  const o = artifact.overview;
  const fields: ProseField[] = [
    { value: o.headline, limit: 140 },
    { value: o.narrative, limit: 2000 },
  ];
  if (o.summary !== undefined) fields.push({ value: o.summary, limit: PROSE_LIMITS.summary });
  for (const p of o.key_points ?? []) fields.push({ value: p, limit: PROSE_LIMITS.keyPoint });
  for (const r of o.blast_radius.breaking_risks) fields.push({ value: r, limit: 200 });
  for (const c of artifact.cohorts) {
    fields.push({ value: c.title, limit: 100 }, { value: c.intent, limit: 400 });
  }
  for (const l of artifact.layers) {
    fields.push({ value: l.title, limit: PROSE_LIMITS.layerTitle }, { value: l.rationale, limit: 600 });
    if (l.diagram !== null) fields.push({ value: l.diagram.title, limit: PROSE_LIMITS.diagramTitle });
    for (const h of l.hunks) if (h.note !== undefined) fields.push({ value: h.note, limit: PROSE_LIMITS.note });
  }
  for (const f of artifact.findings) {
    fields.push({ value: f.title, limit: 140 }, { value: f.explanation, limit: PROSE_LIMITS.explanation });
  }
  return fields;
}

function llmLayerOrders(artifact: ChangeStackArtifactV1): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of artifact.layers) if (!l.is_fallback && l.id !== "layer-generated") m.set(l.id, l.order);
  return m;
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

      const prose = humanizedProse(artifact);
      for (const { value, limit } of prose) {
        expect(hunkIdTokenRe().test(value), `raw hunk id in humanized field, seed ${seed}: ${value}`).toBe(false);
        expect(value.length, `field over limit in seed ${seed}`).toBeLessThanOrEqual(limit);
      }

      const orders = llmLayerOrders(artifact);
      for (const l of artifact.layers) {
        if (l.depends_on === undefined) continue;
        expect(l.depends_on.length).toBeLessThanOrEqual(PROSE_LIMITS.dependsOnMax);
        for (const dep of l.depends_on) {
          const depOrder = orders.get(dep);
          expect(depOrder, `depends_on ${dep} not an LLM layer in seed ${seed}`).toBeDefined();
          expect(depOrder as number, `depends_on not earlier in seed ${seed}`).toBeLessThan(l.order);
        }
      }

      const quotedInSummaryAndPoints = [artifact.overview.summary ?? "", ...(artifact.overview.key_points ?? [])].join(
        "\n",
      );
      const countQuoted = (text: string): number => {
        const present = quotedLines.filter((q) => text.includes(q));
        return present.filter((q) => !present.some((o) => o !== q && o.includes(q))).length;
      };
      expect(countQuoted(quotedInSummaryAndPoints), `quoted lines in summary/points, seed ${seed}`).toBeLessThanOrEqual(
        3,
      );
      expect(countQuoted(artifact.overview.narrative), `quoted lines in narrative, seed ${seed}`).toBeLessThanOrEqual(
        3,
      );

      expect(LegacyArtifactV1_0Schema.safeParse(artifact).success, `legacy parse failed in seed ${seed}`).toBe(true);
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
