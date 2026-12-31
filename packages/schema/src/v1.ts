import { z } from "zod";
import { HUNK_ID_RE } from "./constants.ts";

export const KEY_POINTS_MAX_ITEMS = 10;
export const DEPENDS_ON_MAX_ITEMS = 20;

export const HunkComplexitySchema = z.enum(["low", "medium", "high"]);
export type HunkComplexity = z.infer<typeof HunkComplexitySchema>;

export const LineRangeSchema = z.object({
  file: z.string().min(1),
  start_line: z.int().positive(),
  end_line: z.int().positive(),
  side: z.enum(["LEFT", "RIGHT"]).default("RIGHT"),
});

export const DiagramSchema = z.object({
  type: z.enum(["sequence", "state", "er", "flowchart"]),
  title: z.string().max(120),
  mermaid: z.string().min(10).max(8000),
  node_links: z.record(z.string(), z.array(z.string())).default({}),
});

export const SemanticMoveSchema = z.object({
  id: z.string(),
  from: LineRangeSchema,
  to: LineRangeSchema,
  similarity: z.number().min(0.85).max(1),
  token_edits: z.int().nonnegative(),
  summary: z.string().max(240),
  covered_hunk_ids: z.array(z.string()).min(1),
});

export const FindingSchema = z.object({
  id: z.string(),
  severity: z.enum(["critical", "major", "minor"]),
  category: z.enum(["correctness", "security", "concurrency", "performance", "architecture", "merge_conflict"]),
  title: z.string().max(140),
  explanation: z.string().max(1200),
  location: LineRangeSchema,
  layer_id: z.string(),
  suggestion_code: z.string().optional(),
});

export const LayerHunkRefSchema = z.object({
  hunk_id: z.string().regex(HUNK_ID_RE),
  file: z.string(),
  note: z.string().max(280).optional(),
  complexity: HunkComplexitySchema.optional(),
  focus_lines: z.array(z.int().positive()).max(10).optional(),
});

export const LayerSchema = z.object({
  id: z.string(),
  cohort_id: z.string(),
  order: z.int().positive(),
  title: z.string().max(120),
  rationale: z.string().max(600),
  risk: z.enum(["low", "medium", "high"]),
  is_fallback: z.boolean().default(false),
  depends_on: z.array(z.string().min(1)).max(DEPENDS_ON_MAX_ITEMS).optional(),
  diagram: DiagramSchema.nullable(),
  hunks: z.array(LayerHunkRefSchema).min(1),
});

export const CohortSchema = z.object({
  id: z.string(),
  order: z.int().positive(),
  title: z.string().max(100),
  intent: z.string().max(400),
});

export const SnapshotSchema = z.object({
  repo: z.string(),
  pr_number: z.int().positive(),
  base_sha: z.string().min(7),
  head_sha: z.string().min(7),
  generated_at: z.iso.datetime(),
  generator_version: z.string(),
  model: z.string(),
  stats: z.object({
    files_changed: z.int().nonnegative(),
    additions: z.int().nonnegative(),
    deletions: z.int().nonnegative(),
    total_hunks: z.int().nonnegative(),
    moved_lines_collapsed: z.int().nonnegative(),
  }),
});

export const OverviewSchema = z.object({
  headline: z.string().max(140),
  narrative: z.string().max(2000),
  summary: z.string().max(1000).optional(),
  key_points: z.array(z.string().max(300)).max(KEY_POINTS_MAX_ITEMS).optional(),
  risk_level: z.enum(["low", "medium", "high"]),
  blast_radius: z.object({
    affected_modules: z.array(z.string()),
    upstream_callers: z.array(z.string()),
    breaking_risks: z.array(z.string()),
  }),
});

export const ChangeStackArtifactV1Schema = z.object({
  schema_version: z.literal("1.0"),
  snapshot: SnapshotSchema,
  overview: OverviewSchema,
  cohorts: z.array(CohortSchema).min(1),
  layers: z.array(LayerSchema).min(1),
  findings: z.array(FindingSchema),
  semantic_moves: z.array(SemanticMoveSchema),
});

export type LineRange = z.infer<typeof LineRangeSchema>;
export type Diagram = z.infer<typeof DiagramSchema>;
export type SemanticMove = z.infer<typeof SemanticMoveSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type LayerHunkRef = z.infer<typeof LayerHunkRefSchema>;
export type Layer = z.infer<typeof LayerSchema>;
export type Cohort = z.infer<typeof CohortSchema>;
export type Snapshot = z.infer<typeof SnapshotSchema>;
export type Overview = z.infer<typeof OverviewSchema>;
export type ChangeStackArtifactV1 = z.infer<typeof ChangeStackArtifactV1Schema>;

export type StringLimitKey =
  | "overview.headline"
  | "overview.narrative"
  | "overview.summary"
  | "overview.key_points[]"
  | "cohorts[].title"
  | "cohorts[].intent"
  | "layers[].title"
  | "layers[].rationale"
  | "layers[].hunks[].note"
  | "layers[].diagram.title"
  | "findings[].title"
  | "findings[].explanation"
  | "semantic_moves[].summary";

export const STRING_LIMITS: Readonly<Record<StringLimitKey, number>> = {
  "overview.headline": 140,
  "overview.narrative": 2000,
  "overview.summary": 1000,
  "overview.key_points[]": 300,
  "cohorts[].title": 100,
  "cohorts[].intent": 400,
  "layers[].title": 120,
  "layers[].rationale": 600,
  "layers[].hunks[].note": 280,
  "layers[].diagram.title": 120,
  "findings[].title": 140,
  "findings[].explanation": 1200,
  "semantic_moves[].summary": 240,
};

export function artifactJsonSchema(): object {
  return z.toJSONSchema(ChangeStackArtifactV1Schema, { target: "draft-07", io: "output" });
}
