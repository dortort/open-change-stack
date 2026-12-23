import type { LlmOutput, MapOutput } from "@open-changestack/schema";
import { LlmOutputSchema, MapOutputSchema } from "@open-changestack/schema";
import { z } from "zod";
import { MAP_BATCH_MAX_TOKENS, RETRY_FEEDBACK_MAX_CHARS, SINGLE_PASS_MAX_TOKENS } from "../constants.ts";
import { AnalyzerError } from "../types.ts";
import { planBatches } from "./budget.ts";
import { buildPrompt, buildReducePrompt, type PromptContext } from "./prompt.ts";
import { toProviderSchema } from "./provider-schema.ts";
import type { LlmProvider, LlmResponse } from "./providers.ts";

const DEFAULT_MAX_OUTPUT_TOKENS = 16_000;

export interface SynthesisResult {
  output: LlmOutput;
  calls: number;
  mode: "single" | "map-reduce";
  warnings: string[];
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

async function callWithRetry(
  provider: LlmProvider,
  prompt: { system: string; user: string },
  schemaName: string,
  jsonSchema: Record<string, unknown>,
  schema: z.ZodType<LlmOutput>,
  counter: { calls: number },
): Promise<LlmOutput> {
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

  if (single.estimatedTokens <= SINGLE_PASS_MAX_TOKENS) {
    const outputSchema = toProviderSchemaFor("llm");
    const output = await callWithRetry(
      provider,
      { system: single.system, user: single.user },
      "llm_output",
      outputSchema,
      LlmOutputSchema,
      counter,
    );
    return { output, calls: counter.calls, mode: "single", warnings };
  }

  const batches = planBatches(ctx.hunks, ctx.readingOrder, MAP_BATCH_MAX_TOKENS);
  const mapSchema = toProviderSchemaFor("map");
  const maps: MapOutput[] = [];
  for (const batch of batches) {
    const only = new Set(batch.hunkIds);
    const prompt = buildPrompt(ctx, only);
    const response = await provider.complete({
      system: prompt.system,
      user: prompt.user,
      schemaName: "map_output",
      jsonSchema: mapSchema,
      maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    });
    counter.calls += 1;
    const result = evaluate(response, MapOutputSchema);
    if (result.ok) maps.push(result.value);
    else
      warnings.push(
        `Dropped an unusable map response for directories [${batch.directories.join(", ")}]: ${result.feedback.slice(0, 120)}`,
      );
  }

  const reduce = buildReducePrompt(ctx, maps);
  const reduceSchema = toProviderSchemaFor("llm");
  const output = await callWithRetry(provider, reduce, "llm_output", reduceSchema, LlmOutputSchema, counter);
  return { output, calls: counter.calls, mode: "map-reduce", warnings };
}

function toProviderSchemaFor(which: "llm" | "map"): Record<string, unknown> {
  return toProviderSchema(which === "llm" ? LlmOutputSchema : MapOutputSchema);
}
