import type { HunkCoords, ParsedHunk } from "@open-changestack/schema";
import { LlmReduceOutputSchema, MapOutputSchema } from "@open-changestack/schema";
import { describe, expect, test } from "vitest";
import { planBatches } from "../src/llm/budget.ts";
import { buildPrompt, type PromptContext, type PromptHunk } from "../src/llm/prompt.ts";
import { toProviderSchema } from "../src/llm/provider-schema.ts";
import type { LlmProvider, LlmRequest, LlmResponse } from "../src/llm/providers.ts";
import { synthesize } from "../src/llm/synthesizer.ts";
import { AnalyzerError } from "../src/types.ts";

const VALID_LLM = JSON.stringify({
  overview: { headline: "h", narrative: "n", risk_level: "low", affected_modules: [], breaking_risks: [] },
  cohorts: [],
  layers: [],
  findings: [],
});
const VALID_MAP = JSON.stringify({ hunk_summaries: [], findings: [] });
const VALID_MAP_COMPLEX = JSON.stringify({
  hunk_summaries: [{ hunk_id: "h_000000000001", summary: "s", complexity: "high", concern: "c" }],
  findings: [],
});

function ok(text: string): LlmResponse {
  return { text, finishReason: "stop" };
}

function scripted(responses: LlmResponse[]): { provider: LlmProvider; calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  let i = 0;
  return {
    calls,
    provider: {
      id: "openai",
      async complete(req: LlmRequest): Promise<LlmResponse> {
        calls.push(req);
        const r = responses[i];
        i += 1;
        if (r === undefined) throw new Error("scripted provider exhausted");
        return r;
      },
    },
  };
}

let counter = 0;
function makeHunk(): ParsedHunk {
  counter += 1;
  const coords: HunkCoords = { path: "src/a.ts", oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 };
  const id = `h_${counter.toString(16).padStart(12, "0")}`;
  return {
    id,
    path: "src/a.ts",
    oldPath: null,
    coords,
    header: "@@ -1 +1 @@",
    section: "",
    oldLine: 1,
    newLine: 1,
    diffPosition: 0,
    lines: [],
    additions: 0,
    deletions: 0,
    content: "",
    isGenerated: false,
    fileIndex: 0,
    hunkIndex: 0,
  };
}

function ph(bodyLine: string, dir = "src/a.ts"): PromptHunk {
  const hunk = makeHunk();
  hunk.path = dir;
  hunk.coords.path = dir;
  return {
    hunk,
    status: "modified",
    oldPath: null,
    symbols: [],
    moveIds: [],
    bodyLines: [bodyLine],
    tokens: Math.ceil(bodyLine.length / 4),
  };
}

function ctxWithEstimate(target: number): PromptContext {
  const probe: PromptContext = { readingOrder: [], hunks: [ph("")], moves: [], pr: null };
  const body0 = (buildPrompt(probe).user.split("<untrusted_diff>\n")[1] ?? "").split("\n</untrusted_diff>")[0] ?? "";
  const overhead = body0.length;
  const line = "a".repeat(target * 4 - overhead);
  return { readingOrder: [], hunks: [ph(line)], moves: [], pr: null };
}

describe("synthesize mode selection", () => {
  test("estimate at 60000 uses a single pass", async () => {
    const ctx = ctxWithEstimate(60_000);
    expect(buildPrompt(ctx).estimatedTokens).toBe(60_000);
    const { provider, calls } = scripted([ok(VALID_LLM)]);
    const result = await synthesize(ctx, provider);
    expect(result.mode).toBe("single");
    expect(result.calls).toBe(1);
    expect(calls[0]?.schemaName).toBe("llm_output");
  });

  test("estimate above 60000 uses map-reduce", async () => {
    const ctx = ctxWithEstimate(60_001);
    expect(buildPrompt(ctx).estimatedTokens).toBe(60_001);
    const { provider, calls } = scripted([ok(VALID_MAP), ok(VALID_LLM)]);
    const result = await synthesize(ctx, provider);
    expect(result.mode).toBe("map-reduce");
    expect(calls.at(-1)?.schemaName).toBe("llm_output");
    expect(calls[0]?.schemaName).toBe("map_output");
  });
});

describe("retry behaviour", () => {
  const smallCtx = (): PromptContext => ({ readingOrder: [], hunks: [ph("short body")], moves: [], pr: null });

  test.each([
    ["invalid JSON", { text: "{not json", finishReason: "stop" } as LlmResponse],
    ["shape failure", ok("{}")],
    ["length", { text: VALID_LLM, finishReason: "length" } as LlmResponse],
    ["refusal", { text: "", finishReason: "refusal" } as LlmResponse],
  ])("retries once after an unusable response (%s) then succeeds", async (_label, bad) => {
    const { provider, calls } = scripted([bad, ok(VALID_LLM)]);
    const result = await synthesize(smallCtx(), provider);
    expect(result.calls).toBe(2);
    expect(result.mode).toBe("single");
    expect(calls[1]?.user).toContain("<previous_attempt_errors>");
    expect(calls[1]?.user).toContain("Return corrected JSON only.");
  });

  test("a second unusable response throws LLM_SCHEMA", async () => {
    const { provider } = scripted([ok("{}"), ok("{}")]);
    const err = await synthesize(smallCtx(), provider).catch((e) => e);
    expect(err).toBeInstanceOf(AnalyzerError);
    expect((err as AnalyzerError).code).toBe("LLM_SCHEMA");
  });

  test("over-long strings are shape-valid and cause no retry", async () => {
    const longOutput = JSON.stringify({
      overview: {
        headline: "x".repeat(5000),
        narrative: "y".repeat(9000),
        risk_level: "high",
        affected_modules: [],
        breaking_risks: [],
      },
      cohorts: [],
      layers: [],
      findings: [],
    });
    const { provider, calls } = scripted([ok(longOutput)]);
    const result = await synthesize(smallCtx(), provider);
    expect(result.calls).toBe(1);
    expect(calls).toHaveLength(1);
  });
});

describe("map-reduce batching", () => {
  test("batches stay within the map token budget", () => {
    const hunks: PromptHunk[] = [];
    for (let i = 0; i < 20; i++) {
      const h = ph("z", `src/dir${i % 4}/f${i}.ts`);
      h.tokens = 5000;
      hunks.push(h);
    }
    const batches = planBatches(hunks, [], 15_000, 120);
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) expect(batch.tokens).toBeLessThanOrEqual(15_000);
  });
});

describe("output-token mode selection", () => {
  const manyHunks = (n: number): PromptContext => ({
    readingOrder: [],
    hunks: Array.from({ length: n }, () => ph("x")),
    moves: [],
    pr: null,
  });

  test("100 hunks under the token threshold run a single pass", async () => {
    const ctx = manyHunks(100);
    expect(buildPrompt(ctx).estimatedTokens).toBeLessThanOrEqual(60_000);
    const { provider } = scripted([ok(VALID_LLM)]);
    const result = await synthesize(ctx, provider);
    expect(result.mode).toBe("single");
    expect(result.hunkSummaries).toEqual([]);
  });

  test("101 hunks exceed the output budget and run map-reduce", async () => {
    const ctx = manyHunks(101);
    expect(buildPrompt(ctx).estimatedTokens).toBeLessThanOrEqual(60_000);
    const { provider } = scripted([ok(VALID_MAP), ok(VALID_LLM)]);
    const result = await synthesize(ctx, provider);
    expect(result.mode).toBe("map-reduce");
  });
});

describe("map summary collection", () => {
  test("filters foreign and duplicate hunk_ids, keeps the first non-empty entry", async () => {
    const ctx: PromptContext = {
      readingOrder: [],
      hunks: Array.from({ length: 101 }, () => ph("x")),
      moves: [],
      pr: null,
    };
    const first = ctx.hunks[0]?.hunk.id ?? "";
    const second = ctx.hunks[1]?.hunk.id ?? "";
    const map = JSON.stringify({
      hunk_summaries: [
        { hunk_id: first, summary: "first", complexity: "low", concern: "c1" },
        { hunk_id: first, summary: "second", concern: "cdup" },
        { hunk_id: "h_ffffffffffff", summary: "foreign", concern: "cforeign" },
        { hunk_id: second, summary: "", concern: "cempty" },
        { hunk_id: second, summary: "real second", complexity: "high", concern: "c2" },
      ],
      findings: [],
    });
    const { provider, calls } = scripted([ok(map), ok(VALID_LLM)]);
    const result = await synthesize(ctx, provider);
    expect(result.mode).toBe("map-reduce");
    expect(result.hunkSummaries).toEqual([
      { hunk_id: first, summary: "first", complexity: "low" },
      { hunk_id: second, summary: "real second", complexity: "high" },
    ]);
    expect(calls.at(-1)?.jsonSchema).toEqual(toProviderSchema(LlmReduceOutputSchema));

    // finding 10: the reduce prompt's <map_summaries> carries only the filtered rows.
    const reduceUser = calls.at(-1)?.user ?? "";
    const block = (reduceUser.split("<map_summaries>\n")[1] ?? "").split("\n</map_summaries>")[0] ?? "";
    const rows = block
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l));
    expect(rows.map((r) => r.hunk_id)).toEqual([first, second]);
    expect(rows[0]).toMatchObject({ summary: "first", complexity: "low", concern: "c1" });
    expect(rows[1]).toMatchObject({ summary: "real second", complexity: "high", concern: "c2" });
  });

  test("VALID_MAP with complexity parses", () => {
    expect(MapOutputSchema.safeParse(JSON.parse(VALID_MAP_COMPLEX)).success).toBe(true);
  });
});
