import type { ParsedDiffFile } from "@open-changestack/schema";
import picomatch from "picomatch";

export interface LowerBoundConfig {
  minChangedLines: number;
  minFiles: number;
  minHunks: number;
  logic: "any" | "all";
  alwaysRunPaths: string[];
  forceLabel: string;
}

export interface GateDecision {
  shouldRun: boolean;
  reason: string;
  metrics: {
    effectiveFiles: number;
    effectiveLines: number;
    effectiveHunks: number;
    ignoredFiles: number;
  };
}

interface ThresholdCheck {
  actual: number;
  min: number;
  label: string;
}

export function evaluateLowerBoundGate(
  files: ParsedDiffFile[],
  prLabels: string[],
  config: LowerBoundConfig,
): GateDecision {
  const effective = files.filter((f) => !f.isBinary && !f.isGenerated);
  const effectiveFiles = effective.length;
  const effectiveLines = effective.reduce((sum, f) => sum + f.additions + f.deletions, 0);
  const effectiveHunks = effective.reduce((sum, f) => sum + f.hunks.length, 0);
  const metrics = {
    effectiveFiles,
    effectiveLines,
    effectiveHunks,
    ignoredFiles: files.length - effectiveFiles,
  };

  if (config.forceLabel !== "" && prLabels.includes(config.forceLabel)) {
    return { shouldRun: true, reason: `Forced via label "${config.forceLabel}"`, metrics };
  }

  if (config.alwaysRunPaths.length > 0) {
    const isMatch = picomatch(config.alwaysRunPaths, { dot: true });
    const hit = effective.find((f) => isMatch(f.path));
    if (hit) {
      return { shouldRun: true, reason: `Bypassed via always-run-paths match (${hit.path})`, metrics };
    }
  }

  const thresholds = [config.minChangedLines, config.minFiles, config.minHunks];
  if (!thresholds.some((t) => t > 0)) {
    return { shouldRun: true, reason: "No lower-bound thresholds configured", metrics };
  }

  const checks: ThresholdCheck[] = [];
  if (config.minChangedLines > 0) checks.push({ actual: effectiveLines, min: config.minChangedLines, label: "lines" });
  if (config.minFiles > 0) checks.push({ actual: effectiveFiles, min: config.minFiles, label: "files" });
  if (config.minHunks > 0) checks.push({ actual: effectiveHunks, min: config.minHunks, label: "hunks" });

  const summary = checks.map((c) => `${c.actual}/${c.min} ${c.label}`).join(", ");
  const passed = (c: ThresholdCheck): boolean => c.actual >= c.min;
  const ok = config.logic === "all" ? checks.every(passed) : checks.some(passed);

  return {
    shouldRun: ok,
    reason: ok ? `Threshold met (${summary})` : `Below configured lower bound (${summary})`,
    metrics,
  };
}
