import { z } from "zod";
import { DiagramSchema, FindingSchema, HunkComplexitySchema } from "./v1.ts";

const Risk = z.enum(["low", "medium", "high"]);

export const LlmDiagramSchema = z.object({
  type: DiagramSchema.shape.type,
  title: z.string(),
  mermaid: z.string(),
  node_links: z.array(z.object({ node: z.string(), hunk_ids: z.array(z.string()) })),
});

export const LlmLayerSchema = z.object({
  id: z.string(),
  cohort_id: z.string(),
  order: z.number(),
  title: z.string(),
  rationale: z.string(),
  risk: Risk,
  depends_on: z.array(z.string()).nullable().optional(),
  diagram: LlmDiagramSchema.nullable(),
  hunks: z.array(
    z.object({
      hunk_id: z.string(),
      note: z.string().nullable(),
      complexity: HunkComplexitySchema.nullable().optional(),
      focus_lines: z.array(z.number()).nullable(),
    }),
  ),
});

export const LlmReduceLayerSchema = z.object({
  id: z.string(),
  cohort_id: z.string(),
  order: z.number(),
  title: z.string(),
  rationale: z.string(),
  risk: Risk,
  depends_on: z.array(z.string()).nullable().optional(),
  diagram: LlmDiagramSchema.nullable(),
  hunks: z.array(
    z.object({
      hunk_id: z.string(),
      note: z.string().nullable(),
      focus_lines: z.array(z.number()).nullable(),
    }),
  ),
});

export const LlmLocationSchema = z.object({
  file: z.string(),
  start_line: z.number(),
  end_line: z.number(),
  side: z.enum(["LEFT", "RIGHT"]),
});

export const LlmFindingSchema = z.object({
  id: z.string(),
  severity: FindingSchema.shape.severity,
  category: FindingSchema.shape.category,
  title: z.string(),
  explanation: z.string(),
  location: LlmLocationSchema,
  layer_id: z.string(),
  suggestion_code: z.string().nullable(),
});

export const LlmCohortSchema = z.object({
  id: z.string(),
  order: z.number(),
  title: z.string(),
  intent: z.string(),
});

const LlmOverviewSchema = z.object({
  headline: z.string(),
  narrative: z.string().nullable(),
  summary: z.string().nullable().optional(),
  key_points: z.array(z.string()).nullable().optional(),
  risk_level: Risk,
  affected_modules: z.array(z.string()),
  breaking_risks: z.array(z.string()),
});

export const LlmOutputSchema = z.object({
  overview: LlmOverviewSchema,
  cohorts: z.array(LlmCohortSchema),
  layers: z.array(LlmLayerSchema),
  findings: z.array(LlmFindingSchema),
});

export const LlmReduceOutputSchema = z.object({
  overview: LlmOverviewSchema,
  cohorts: z.array(LlmCohortSchema),
  layers: z.array(LlmReduceLayerSchema),
  findings: z.array(LlmFindingSchema),
});

export const MapOutputSchema = z.object({
  hunk_summaries: z.array(
    z.object({
      hunk_id: z.string(),
      summary: z.string(),
      complexity: HunkComplexitySchema.nullable().optional(),
      concern: z.string(),
    }),
  ),
  findings: z.array(LlmFindingSchema),
});

export type LlmOutput = z.infer<typeof LlmOutputSchema>;
export type LlmReduceOutput = z.infer<typeof LlmReduceOutputSchema>;
export type MapOutput = z.infer<typeof MapOutputSchema>;
