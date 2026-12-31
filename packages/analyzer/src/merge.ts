import type { Layer, LlmOutput, ParsedDiff, SemanticMove, Snapshot, SnapshotMeta } from "@open-changestack/schema";
import {
  GENERATED_LAYER_ID,
  GENERATED_LAYER_RATIONALE,
  GENERATED_LAYER_TITLE,
  OTHER_COHORT_ID,
} from "@open-changestack/schema";
import type { HunkSummary } from "./llm/synthesizer.ts";

export interface DeterministicLayers {
  generated: Layer | null;
}

export function movedLinesCollapsed(moves: SemanticMove[]): number {
  return moves.reduce((sum, m) => sum + (m.from.end_line - m.from.start_line + 1), 0);
}

export function buildDeterministicLayers(diff: ParsedDiff): DeterministicLayers {
  const generatedHunks = [...diff.manifest.values()].filter((h) => h.isGenerated);
  if (generatedHunks.length === 0) return { generated: null };

  const generated: Layer = {
    id: GENERATED_LAYER_ID,
    cohort_id: OTHER_COHORT_ID,
    order: 1,
    title: GENERATED_LAYER_TITLE,
    rationale: GENERATED_LAYER_RATIONALE,
    risk: "low",
    is_fallback: false,
    diagram: null,
    hunks: generatedHunks.map((h) => ({ hunk_id: h.id, file: h.path })),
  };
  return { generated };
}

export interface MergedCandidate {
  llm: LlmOutput;
  deterministic: DeterministicLayers;
  snapshot: Snapshot;
  upstreamCallers: string[];
  moves: SemanticMove[];
  hunkSummaries: HunkSummary[];
}

export function mergeArtifact(args: {
  llm: LlmOutput;
  diff: ParsedDiff;
  snapshot: SnapshotMeta;
  model: string;
  moves: SemanticMove[];
  upstreamCallers: string[];
  hunkSummaries: HunkSummary[];
}): MergedCandidate {
  const { llm, diff, snapshot, model, moves, upstreamCallers, hunkSummaries } = args;
  let additions = 0;
  let deletions = 0;
  for (const file of diff.files) {
    additions += file.additions;
    deletions += file.deletions;
  }

  const fullSnapshot: Snapshot = {
    repo: snapshot.repo,
    pr_number: snapshot.prNumber,
    base_sha: snapshot.baseSha,
    head_sha: snapshot.headSha,
    generated_at: snapshot.generatedAt ?? new Date().toISOString(),
    generator_version: snapshot.generatorVersion,
    model,
    stats: {
      files_changed: diff.files.length,
      additions,
      deletions,
      total_hunks: diff.manifest.size,
      moved_lines_collapsed: movedLinesCollapsed(moves),
    },
  };

  return {
    llm,
    deterministic: buildDeterministicLayers(diff),
    snapshot: fullSnapshot,
    upstreamCallers,
    moves,
    hunkSummaries,
  };
}
