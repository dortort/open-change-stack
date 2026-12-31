import type { HunkComplexity, LlmOutput, MapOutput } from "@open-changestack/schema";
import { LlmOutputSchema, LlmReduceOutputSchema, MapOutputSchema } from "@open-changestack/schema";
import { z } from "zod";
import {
  estimateSinglePassOutputTokens,
  MAP_BATCH_MAX_HUNKS,
  MAP_BATCH_MAX_TOKENS,
  RETRY_FEEDBACK_MAX_CHARS,
  SINGLE_PASS_MAX_OUTPUT_TOKENS,
  SINGLE_PASS_MAX_TOKENS,
} from "../constants.ts";
import { AnalyzerError } from "../types.ts";
import { planBatches } from "./budget.ts";
import { buildPrompt, buildReducePrompt, type PromptContext, type ReduceSummaryRow } from "./prompt.ts";
import { toProviderSchema } from "./provider-schema.ts";
import type { LlmProvider, LlmResponse } from "./providers.ts";

const DEFAULT_MAX_OUTPUT_TOKENS = 16_000;

export interface HunkSummary {
  hunk_id: string;
  summary: string;
  complexity: HunkComplexity | null;
}

export interface SynthesisResult {
  output: LlmOutput;
  calls: number;
  mode: "single" | "map-reduce";
  warnings: string[];
  hunkSummaries: HunkSummary[];
}

type Unusable = { ok: false; feedback: string };
type Parsed<T> = { ok: true; value: T };

function evaluate<T>(response: LlmResponse, schema: z.ZodType<T>): Parsed<T> | Unusable {
  if (response.finishReason === "length") return { ok: false, feedback: "Output was cut off at the token limit." };
  if (response.finishReason === "refusal") return { ok: false, feedback: "The model refused the request." };
  let json: unknown;
  try {
    json = JSON.parse(response.text);
  } catch (err) {
    return { ok: false, feedback: err instanceof Error ? err.message : String(err) };
  }
  const result = schema.safeParse(json);
  if (!result.success) return { ok: false, feedback: z.prettifyError(result.error) };
  return { ok: true, value: result.data };
}

function withFeedback(user: string, feedback: string): string {
  const trimmed = feedback.slice(0, RETRY_FEEDBACK_MAX_CHARS);
  return `${user}\n\n<previous_attempt_errors>${trimmed}</previous_attempt_errors>\nReturn corrected JSON only.`;
}

async function callWithRetry<T extends LlmOutput>(
  provider: LlmProvider,
  prompt: { system: string; user: string },
  schemaName: string,
  jsonSchema: Record<string, unknown>,
  schema: z.ZodType<T>,
  counter: { calls: number },
): Promise<T> {
  const first = await provider.complete({
    system: prompt.system,
    user: prompt.user,
    schemaName,
    jsonSchema,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
  });
  counter.calls += 1;
  const firstResult = evaluate(first, schema);
  if (firstResult.ok) return firstResult.value;

  const retryUser = withFeedback(prompt.user, firstResult.feedback);
  const second = await provider.complete({
    system: prompt.system,
    user: retryUser,
    schemaName,
    jsonSchema,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
  });
  counter.calls += 1;
  const secondResult = evaluate(second, schema);
  if (secondResult.ok) return secondResult.value;

  throw new AnalyzerError(
    "LLM_SCHEMA",
    `LLM output was unusable after one retry: ${secondResult.feedback.slice(0, 200)}`,
  );
}

export async function synthesize(ctx: PromptContext, provider: LlmProvider): Promise<SynthesisResult> {
  const counter = { calls: 0 };
  const warnings: string[] = [];
  const single = buildPrompt(ctx);

  if (
    single.estimatedTokens <= SINGLE_PASS_MAX_TOKENS &&
    estimateSinglePassOutputTokens(ctx.hunks.length) <= SINGLE_PASS_MAX_OUTPUT_TOKENS
  ) {
    const outputSchema = toProviderSchemaFor("llm");
    const output = await callWithRetry(
      provider,
      { system: single.system, user: single.user },
      "llm_output",
      outputSchema,
      LlmOutputSchema,
      counter,
    );
    return { output, calls: counter.calls, mode: "single", warnings, hunkSummaries: [] };
  }

  const batches = planBatches(ctx.hunks, ctx.readingOrder, MAP_BATCH_MAX_TOKENS, MAP_BATCH_MAX_HUNKS);
  const mapSchema = toProviderSchemaFor("map");
  const maps: MapOutput[] = [];
  const hunkSummaries: HunkSummary[] = [];
  const reduceSummaries: ReduceSummaryRow[] = [];
  const seenSummaryHunks = new Set<string>();
  for (const batch of batches) {
    const batchIds = new Set(batch.hunkIds);
    const prompt = buildPrompt(ctx, batchIds);
    const response = await provider.complete({
      system: prompt.system,
      user: prompt.user,
      schemaName: "map_output",
      jsonSchema: mapSchema,
      maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    });
    counter.calls += 1;
    const result = evaluate(response, MapOutputSchema);
    if (result.ok) {
      maps.push(result.value);
      for (const s of result.value.hunk_summaries) {
        if (!batchIds.has(s.hunk_id) || seenSummaryHunks.has(s.hunk_id) || s.summary === "") continue;
        seenSummaryHunks.add(s.hunk_id);
        hunkSummaries.push({ hunk_id: s.hunk_id, summary: s.summary, complexity: s.complexity ?? null });
        reduceSummaries.push({
          hunk_id: s.hunk_id,
          summary: s.summary,
          complexity: s.complexity ?? null,
          concern: s.concern,
        });
      }
    } else
      warnings.push(
        `Dropped an unusable map response for directories [${batch.directories.join(", ")}]: ${result.feedback.slice(0, 120)}`,
      );
  }

  const reduce = buildReducePrompt(ctx, reduceSummaries, maps);
  const reduceSchema = toProviderSchemaFor("reduce");
  const output = await callWithRetry(provider, reduce, "llm_output", reduceSchema, LlmReduceOutputSchema, counter);
  return { output, calls: counter.calls, mode: "map-reduce", warnings, hunkSummaries };
}

function toProviderSchemaFor(which: "llm" | "reduce" | "map"): Record<string, unknown> {
  if (which === "map") return toProviderSchema(MapOutputSchema);
  if (which === "reduce") return toProviderSchema(LlmReduceOutputSchema);
  return toProviderSchema(LlmOutputSchema);
}
