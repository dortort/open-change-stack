import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerifierReport } from "@open-changestack/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeStepSummary } from "../src/summary.ts";

function emptyReport(): VerifierReport {
  return {
    purgedHunkIds: [],
    droppedLayerIds: [],
    repointedFindingIds: [],
    droppedFindingIds: [],
    clampedFindingIds: [],
    nulledDiagramLayerIds: [],
    fallbackHunkIds: [],
    renamedIds: [],
    truncatedFields: [],
    droppedSuggestionIds: [],
    quotedCodeRemovedFields: [],
    refutedFindingIds: [],
    staleClaimFindingIds: [],
    humanizedFields: [],
    droppedDependsOn: [],
    backfilledNoteHunkIds: [],
  };
}

describe("writeStepSummary Stage D repairs counts (AA67 g)", () => {
  let summaryPath: string;
  const previous = process.env.GITHUB_STEP_SUMMARY;

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), "ocs-summary-"));
    summaryPath = join(dir, "summary.md");
    await writeFile(summaryPath, "");
    process.env.GITHUB_STEP_SUMMARY = summaryPath;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = previous;
  });

  it("renders the five new report counts on one line", async () => {
    const report = emptyReport();
    report.refutedFindingIds = ["f1", "f2"];
    report.staleClaimFindingIds = ["f3"];
    report.humanizedFields = ["overview.headline", "layers[0].title", "findings[0].explanation", "overview.summary"];
    report.backfilledNoteHunkIds = ["h_a", "h_b", "h_c", "h_d", "h_e"];
    report.droppedDependsOn = ["layer-2->layer-9"];

    await writeStepSummary({ decision: null, skipReason: null, outcome: null, report, mode: "auto", parity: null });

    const text = await readFile(summaryPath, "utf8");
    expect(text).toContain("## Stage D repairs");
    expect(text).toContain(
      "- Findings filtered: self-refuted 2; stale version claims 1; fields humanized: 4; notes backfilled: 5; dependencies dropped: 1",
    );
  });
});
