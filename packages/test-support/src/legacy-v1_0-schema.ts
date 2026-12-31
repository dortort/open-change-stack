import { HUNK_ID_RE } from "@open-changestack/schema";
import { z } from "zod";

const LegacyLineRangeSchema = z.object({
  file: z.string().min(1),
  start_line: z.int().positive(),
  end_line: z.int().positive(),
  side: z.enum(["LEFT", "RIGHT"]).default("RIGHT"),
});

const LegacyDiagramSchema = z.object({
  type: z.enum(["sequence", "state", "er", "flowchart"]),
  title: z.string().max(120),
  mermaid: z.string().min(10).max(8000),
  node_links: z.record(z.string(), z.array(z.string())).default({}),
});

const LegacySemanticMoveSchema = z.object({
  id: z.string(),
  from: LegacyLineRangeSchema,
  to: LegacyLineRangeSchema,
  similarity: z.number().min(0.85).max(1),
  token_edits: z.int().nonnegative(),
  summary: z.string().max(240),
  covered_hunk_ids: z.array(z.string()).min(1),
});

const LegacyFindingSchema = z.object({
  id: z.string(),
  severity: z.enum(["critical", "major", "minor"]),
  category: z.enum(["correctness", "security", "concurrency", "performance", "architecture", "merge_conflict"]),
  title: z.string().max(140),
  explanation: z.string().max(1200),
  location: LegacyLineRangeSchema,
  layer_id: z.string(),
  suggestion_code: z.string().optional(),
});

const LegacyLayerHunkRefSchema = z.object({
  hunk_id: z.string().regex(HUNK_ID_RE),
  file: z.string(),
  note: z.string().max(280).optional(),
  focus_lines: z.array(z.int().positive()).max(10).optional(),
});

const LegacyLayerSchema = z.object({
  id: z.string(),
  cohort_id: z.string(),
  order: z.int().positive(),
  title: z.string().max(120),
  rationale: z.string().max(600),
  risk: z.enum(["low", "medium", "high"]),
  is_fallback: z.boolean().default(false),
  diagram: LegacyDiagramSchema.nullable(),
  hunks: z.array(LegacyLayerHunkRefSchema).min(1),
});

const LegacyCohortSchema = z.object({
  id: z.string(),
  order: z.int().positive(),
  title: z.string().max(100),
  intent: z.string().max(400),
});

const LegacySnapshotSchema = z.object({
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

const LegacyOverviewSchema = z.object({
  headline: z.string().max(140),
  narrative: z.string().max(2000),
  risk_level: z.enum(["low", "medium", "high"]),
  blast_radius: z.object({
    affected_modules: z.array(z.string()),
    upstream_callers: z.array(z.string()),
    breaking_risks: z.array(z.string()),
  }),
});

export const LegacyArtifactV1_0Schema = z.object({
  schema_version: z.literal("1.0"),
  snapshot: LegacySnapshotSchema,
  overview: LegacyOverviewSchema,
  cohorts: z.array(LegacyCohortSchema).min(1),
  layers: z.array(LegacyLayerSchema).min(1),
  findings: z.array(LegacyFindingSchema),
  semantic_moves: z.array(LegacySemanticMoveSchema),
});

export type LegacyArtifactV1_0 = z.infer<typeof LegacyArtifactV1_0Schema>;
