import { readFile } from "node:fs/promises";
import type { ChangeStackArtifactV1, LlmOutput, ParsedDiff } from "@open-changestack/schema";
import { parseUnifiedDiff } from "@open-changestack/schema";
import { fixturePath, GATEWAY_META, gatewayIsLinguistGenerated } from "@open-changestack/test-support";
import { beforeAll, describe, expect, test } from "vitest";
import { mergeArtifact } from "../src/merge.ts";
import { type MermaidEvaluator, verifyArtifact } from "../src/verifier.ts";

let diff: ParsedDiff;
const keepAll: MermaidEvaluator = {
  async evaluate() {
    return true;
  },
};

beforeAll(async () => {
  diff = await parseUnifiedDiff(await readFile(fixturePath("gateway.diff"), "utf8"), {
    isLinguistGenerated: gatewayIsLinguistGenerated,
  });
});

function coveredIds(artifact: ChangeStackArtifactV1): Set<string> {
  const ids = new Set<string>();
  for (const layer of artifact.layers) for (const ref of layer.hunks) ids.add(ref.hunk_id);
  return ids;
}

async function verify(llm: LlmOutput) {
  const candidate = mergeArtifact({
    llm,
    diff,
    snapshot: GATEWAY_META,
    model: "m",
    moves: [],
    upstreamCallers: [],
    hunkSummaries: [],
  });
  return verifyArtifact(candidate, { diff, mermaid: keepAll });
}

function base(): LlmOutput {
  return {
    overview: { headline: "h", narrative: "n", risk_level: "low", affected_modules: [], breaking_risks: [] },
    cohorts: [{ id: "c1", order: 1, title: "C", intent: "i" }],
    layers: [],
    findings: [],
  };
}

describe("I1: every manifest hunk is in a layer after Stage D", () => {
  test("empty LLM output still covers every hunk via fallback and generated layers", async () => {
    const { artifact } = await verify(base());
    expect(coveredIds(artifact)).toEqual(new Set(diff.manifest.keys()));
  });

  test("partial coverage puts the rest in layer-uncategorized", async () => {
    const llm = base();
    llm.layers = [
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
    ];
    const { artifact } = await verify(llm);
    expect(coveredIds(artifact)).toEqual(new Set(diff.manifest.keys()));
    expect(artifact.layers.some((l) => l.id === "layer-uncategorized")).toBe(true);
  });

  test("invalid and generated refs do not hide any hunk", async () => {
    const llm = base();
    llm.layers = [
      {
        id: "L1",
        cohort_id: "c1",
        order: 1,
        title: "T",
        rationale: "r",
        risk: "low",
        diagram: null,
        hunks: [
          { hunk_id: "h_ffffffffffff", note: null, focus_lines: null },
          { hunk_id: "h_22aaa7c327ab", note: null, focus_lines: null },
          { hunk_id: "h_e3c6f286966c", note: null, focus_lines: null },
        ],
      },
    ];
    const { artifact } = await verify(llm);
    expect(coveredIds(artifact)).toEqual(new Set(diff.manifest.keys()));
  });
});
