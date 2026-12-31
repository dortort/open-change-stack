import * as core from "@actions/core";
import type { VerifierReport } from "@open-changestack/schema";
import type { GateDecision } from "./gate.ts";
import type { PublishOutcome } from "./publisher.ts";

export async function writeStepSummary(s: {
  decision: GateDecision | null;
  skipReason: string | null;
  outcome: PublishOutcome | null;
  report: VerifierReport | null;
  mode: string;
  parity: { onlyLocal: number; onlyGitHub: number } | null;
}): Promise<void> {
  const lines: string[] = ["# Open Change Stack"];

  if (s.skipReason !== null) {
    lines.push("", `**Skipped:** ${s.skipReason}`);
  } else {
    lines.push("", `**Mode:** ${s.mode}`);
  }

  if (s.decision !== null) {
    const m = s.decision.metrics;
    lines.push(
      "",
      "## Stage 0 gate",
      `- Decision: ${s.decision.shouldRun ? "run" : "skip"} — ${s.decision.reason}`,
      `- Effective: ${m.effectiveFiles} files, ${m.effectiveLines} lines, ${m.effectiveHunks} hunks (${m.ignoredFiles} ignored)`,
    );
  }

  if (s.outcome !== null) {
    const o = s.outcome;
    lines.push(
      "",
      "## Publication",
      `- Tier: ${o.tier}${o.ref !== null ? ` (ref ${o.ref})` : ""}`,
      `- Comment: ${o.commentChars} chars, payload ${o.payloadChars} chars / ${o.gzipBytes} gzip bytes`,
      `- Diagram included: ${o.diagramIncluded ? "yes" : "no"}; trimmed: ${o.trimmed ? "yes" : "no"}`,
    );
    for (const w of o.warnings) lines.push(`- Warning: ${w}`);
  }

  if (s.report !== null) {
    const r = s.report;
    lines.push(
      "",
      "## Stage D repairs",
      `- Purged hunks: ${r.purgedHunkIds.length}; dropped layers: ${r.droppedLayerIds.length}; fallback hunks: ${r.fallbackHunkIds.length}`,
      `- Findings repointed: ${r.repointedFindingIds.length}; dropped: ${r.droppedFindingIds.length}; clamped: ${r.clampedFindingIds.length}`,
      `- Diagrams nulled: ${r.nulledDiagramLayerIds.length}; truncated fields: ${r.truncatedFields.length}; quoted-code removed: ${r.quotedCodeRemovedFields.length}`,
      `- Findings filtered: self-refuted ${r.refutedFindingIds.length}; stale version claims ${r.staleClaimFindingIds.length}; fields humanized: ${r.humanizedFields.length}; notes backfilled: ${r.backfilledNoteHunkIds.length}; dependencies dropped: ${r.droppedDependsOn.length}`,
    );
  }

  if (s.parity !== null) {
    lines.push(
      "",
      "## Local vs GitHub diff parity",
      `- Hunks only in local diff: ${s.parity.onlyLocal}; only in GitHub diff: ${s.parity.onlyGitHub}`,
    );
  }

  await core.summary.addRaw(`${lines.join("\n")}\n`).write();
}
