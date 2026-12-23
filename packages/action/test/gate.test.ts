import type { ParsedDiffFile, ParsedHunk } from "@open-changestack/schema";
import { describe, expect, it } from "vitest";
import { evaluateLowerBoundGate, type LowerBoundConfig } from "../src/gate.ts";

function hunk(): ParsedHunk {
  return {
    id: "h_000000000000",
    path: "x",
    oldPath: null,
    coords: { path: "x", oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 },
    header: "",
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

function file(o: Partial<ParsedDiffFile> & { path: string }): ParsedDiffFile {
  return {
    path: o.path,
    oldPath: o.oldPath ?? null,
    status: o.status ?? "modified",
    oldMode: null,
    newMode: null,
    similarity: null,
    isBinary: o.isBinary ?? false,
    isLockfile: o.isLockfile ?? false,
    isGenerated: o.isGenerated ?? false,
    generatedReason: o.generatedReason ?? null,
    additions: o.additions ?? 0,
    deletions: o.deletions ?? 0,
    hunks: o.hunks ?? [hunk()],
  };
}

const baseConfig: LowerBoundConfig = {
  minChangedLines: 0,
  minFiles: 0,
  minHunks: 0,
  logic: "any",
  alwaysRunPaths: [],
  forceLabel: "changestack:force",
};

describe("evaluateLowerBoundGate", () => {
  it("computes effective metrics excluding binary and generated files", () => {
    const files = [
      file({ path: "src/a.ts", additions: 10, deletions: 2, hunks: [hunk(), hunk()] }),
      file({ path: "pnpm-lock.yaml", additions: 100, deletions: 1, isGenerated: true, isLockfile: true }),
      file({ path: "img.png", additions: 0, deletions: 0, isBinary: true, hunks: [] }),
    ];
    const d = evaluateLowerBoundGate(files, [], baseConfig);
    expect(d.metrics).toEqual({ effectiveFiles: 1, effectiveLines: 12, effectiveHunks: 2, ignoredFiles: 2 });
  });

  it("row 1: force label wins over everything", () => {
    const files = [file({ path: "src/a.ts", additions: 1, deletions: 0 })];
    const d = evaluateLowerBoundGate(files, ["changestack:force"], {
      ...baseConfig,
      minFiles: 99,
      alwaysRunPaths: ["nope/**"],
    });
    expect(d.shouldRun).toBe(true);
    expect(d.reason).toBe('Forced via label "changestack:force"');
  });

  it("row 1: an empty force label never matches", () => {
    const files = [file({ path: "src/a.ts" })];
    const d = evaluateLowerBoundGate(files, [""], { ...baseConfig, forceLabel: "", minFiles: 99 });
    expect(d.shouldRun).toBe(false);
  });

  it("row 2: always-run-paths matches the first effective file in order", () => {
    const files = [file({ path: "README.md", additions: 1 }), file({ path: "src/auth/login.ts", additions: 1 })];
    const d = evaluateLowerBoundGate(files, [], { ...baseConfig, minFiles: 99, alwaysRunPaths: ["src/auth/**"] });
    expect(d.shouldRun).toBe(true);
    expect(d.reason).toBe("Bypassed via always-run-paths match (src/auth/login.ts)");
  });

  it("row 2: a generated file does not satisfy always-run-paths", () => {
    const files = [file({ path: "src/generated/client.ts", isGenerated: true, generatedReason: "linguist" })];
    const d = evaluateLowerBoundGate(files, [], { ...baseConfig, minFiles: 99, alwaysRunPaths: ["src/generated/**"] });
    expect(d.shouldRun).toBe(false);
  });

  it("row 3: no configured thresholds always runs", () => {
    const files = [file({ path: "src/a.ts" })];
    const d = evaluateLowerBoundGate(files, [], baseConfig);
    expect(d.shouldRun).toBe(true);
    expect(d.reason).toBe("No lower-bound thresholds configured");
  });

  it("row 4 any: passes when a single threshold is met", () => {
    const files = [file({ path: "src/a.ts", additions: 50, deletions: 0 })];
    const d = evaluateLowerBoundGate(files, [], { ...baseConfig, minChangedLines: 40, minFiles: 5, logic: "any" });
    expect(d.shouldRun).toBe(true);
    expect(d.reason).toBe("Threshold met (50/40 lines, 1/5 files)");
  });

  it("row 4 all: fails when any threshold is unmet, summary lists lines then files then hunks", () => {
    const files = [file({ path: "src/a.ts", additions: 50, deletions: 0, hunks: [hunk()] })];
    const d = evaluateLowerBoundGate(files, [], {
      ...baseConfig,
      minChangedLines: 40,
      minFiles: 2,
      minHunks: 1,
      logic: "all",
    });
    expect(d.shouldRun).toBe(false);
    expect(d.reason).toBe("Below configured lower bound (50/40 lines, 1/2 files, 1/1 hunks)");
  });

  it("row 4 all: passes when every configured threshold is met", () => {
    const files = [
      file({ path: "src/a.ts", additions: 30, deletions: 10, hunks: [hunk(), hunk()] }),
      file({ path: "src/b.ts", additions: 5, deletions: 0, hunks: [hunk()] }),
    ];
    const d = evaluateLowerBoundGate(files, [], {
      ...baseConfig,
      minChangedLines: 40,
      minFiles: 2,
      minHunks: 3,
      logic: "all",
    });
    expect(d.shouldRun).toBe(true);
    expect(d.reason).toBe("Threshold met (45/40 lines, 2/2 files, 3/3 hunks)");
  });

  it("lockfile-only change yields zero effective metrics", () => {
    const files = [file({ path: "pnpm-lock.yaml", additions: 20, deletions: 3, isGenerated: true, isLockfile: true })];
    const d = evaluateLowerBoundGate(files, [], { ...baseConfig, minFiles: 1 });
    expect(d.metrics.effectiveFiles).toBe(0);
    expect(d.metrics.ignoredFiles).toBe(1);
    expect(d.shouldRun).toBe(false);
    expect(d.reason).toBe("Below configured lower bound (0/1 files)");
  });
});
