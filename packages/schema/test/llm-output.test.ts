import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LlmOutputSchema, LlmReduceOutputSchema, MapOutputSchema } from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const gatewayLlm = JSON.parse(
  readFileSync(join(here, "..", "..", "test-support", "fixtures", "gateway.llm-output.json"), "utf8"),
);

describe("LlmOutputSchema (shape-only)", () => {
  it("accepts the gateway fixture output", () => {
    expect(LlmOutputSchema.safeParse(gatewayLlm).success).toBe(true);
  });

  it("accepts over-long strings, zero lines and malformed ids without complaint", () => {
    const output = {
      overview: {
        headline: "h".repeat(5000),
        narrative: "n".repeat(10000),
        risk_level: "high",
        affected_modules: [],
        breaking_risks: [],
      },
      cohorts: [],
      layers: [
        {
          id: "L",
          cohort_id: "C",
          order: 1,
          title: "t".repeat(4000),
          rationale: "",
          risk: "low",
          diagram: null,
          hunks: [{ hunk_id: "NOT_A_VALID_ID", note: null, focus_lines: null }],
        },
      ],
      findings: [
        {
          id: "f",
          severity: "critical",
          category: "security",
          title: "",
          explanation: "",
          location: { file: "x", start_line: 0, end_line: -4, side: "RIGHT" },
          layer_id: "L",
          suggestion_code: null,
        },
      ],
    };
    expect(LlmOutputSchema.safeParse(output).success).toBe(true);
  });

  it("still rejects a wrong-typed field", () => {
    const output = structuredClone(gatewayLlm);
    output.layers[0].order = "first";
    expect(LlmOutputSchema.safeParse(output).success).toBe(false);
  });

  it("node_links is a list of pairs, not a record", () => {
    const diagram = gatewayLlm.layers.find((l: { diagram: unknown }) => l.diagram !== null)?.diagram;
    expect(Array.isArray(diagram.node_links)).toBe(true);
    expect(diagram.node_links[0]).toMatchObject({ node: expect.any(String), hunk_ids: expect.any(Array) });
  });

  it("still parses a 1.0-shape output with no new keys and a string narrative", () => {
    const old = {
      overview: {
        headline: "Headline",
        narrative: "A plain narrative string from the 1.0 era.",
        risk_level: "low",
        affected_modules: [],
        breaking_risks: [],
      },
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
      findings: [],
    };
    expect(LlmOutputSchema.safeParse(old).success).toBe(true);
  });
});

describe("LlmReduceOutputSchema (shape-only)", () => {
  it("accepts everything a 1.0 reduce output contained (1.0-shape layer hunks)", () => {
    const reduce = {
      overview: {
        headline: "Headline",
        narrative: "A plain narrative string.",
        risk_level: "medium",
        affected_modules: ["src/limiter"],
        breaking_risks: ["risk"],
      },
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
          hunks: [{ hunk_id: "h_5d294a9d3784", note: "n", focus_lines: [1, 2] }],
        },
      ],
      findings: [],
    };
    expect(LlmReduceOutputSchema.safeParse(reduce).success).toBe(true);
  });
});

describe("MapOutputSchema (shape-only)", () => {
  it("accepts a bare map response", () => {
    const map = {
      hunk_summaries: [{ hunk_id: "h", summary: "s".repeat(1000), concern: "c".repeat(500) }],
      findings: [],
    };
    expect(MapOutputSchema.safeParse(map).success).toBe(true);
  });
});
