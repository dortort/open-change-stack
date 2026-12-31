import {
  type ChangeStackArtifactV1,
  type Layer,
  type LayerHunkRef,
  type ParsedDiffFile,
  type ParsedHunk,
  parseUnifiedDiff,
} from "@open-changestack/schema";
import { readFixture } from "@open-changestack/test-support";
import { beforeAll, describe, expect, it } from "vitest";
import type { WorkspaceData } from "../src/content/loader.ts";
import type { HydrationResult } from "../src/shared/hydrate.ts";
import { hydrate } from "../src/shared/hydrate.ts";
import { buildModel } from "../src/ui/model.ts";

function liveHunk(id: string, newStart: number, oldStart: number, additions: number, deletions: number): ParsedHunk {
  return {
    id,
    coords: { path: "x", newStart, newLines: 3, oldStart, oldLines: 3 },
    additions,
    deletions,
  } as unknown as ParsedHunk;
}

function diffFile(path: string, status: ParsedDiffFile["status"], oldPath: string | null): ParsedDiffFile {
  return { path, status, oldPath, isBinary: false } as unknown as ParsedDiffFile;
}

function ref(hunk_id: string, file: string): LayerHunkRef {
  return { hunk_id, file } as unknown as LayerHunkRef;
}

function workspace(
  hydration: HydrationResult,
  files: ParsedDiffFile[],
  artifact?: Partial<ChangeStackArtifactV1>,
): WorkspaceData {
  return {
    artifact: {
      cohorts: [],
      findings: [],
      semantic_moves: [],
      layers: [],
      ...artifact,
    } as unknown as ChangeStackArtifactV1,
    hydration,
    files,
  } as unknown as WorkspaceData;
}

describe("buildModel file grouping", () => {
  const layer = {
    id: "L1",
    cohort_id: "C1",
    order: 1,
    title: "L1",
    rationale: "r",
    risk: "low",
    diagram: null,
  } as unknown as Layer;
  const h2 = liveHunk("h2", 5, 5, 3, 1);
  const h1a = liveHunk("h1a", 20, 20, 2, 0);
  const h1b = liveHunk("h1b", 5, 5, 1, 1);
  const hydration: HydrationResult = {
    layers: [
      {
        layer,
        refs: [
          { ref: ref("h2", "b.ts"), live: h2 },
          { ref: ref("h1a", "a.ts"), live: h1a },
          { ref: ref("h1b", "a.ts"), live: h1b },
          { ref: ref("hstale", "a.ts"), live: null },
        ],
      },
    ],
    remaining: [],
    staleIds: ["hstale"],
  };
  const files = [diffFile("b.ts", "modified", null), diffFile("a.ts", "modified", null)];

  it("orders file groups by first appearance among the refs", () => {
    const model = buildModel(workspace(hydration, files));
    expect(model.layers[0]?.files.map((f) => f.path)).toEqual(["b.ts", "a.ts"]);
  });

  it("sorts live hunks within a file by position and puts stale refs last", () => {
    const model = buildModel(workspace(hydration, files));
    const aGroup = model.layers[0]?.files.find((f) => f.path === "a.ts");
    expect(aGroup?.hunks.map((h) => h.hunkId)).toEqual(["h1b", "h1a", "hstale"]);
  });

  it("computes stats from live hunks only", () => {
    const model = buildModel(workspace(hydration, files));
    expect(model.layers[0]?.stats).toEqual({ files: 2, additions: 6, deletions: 2 });
  });

  it("resolves layerOfHunk to the first layer that references the hunk", () => {
    const model = buildModel(workspace(hydration, files));
    expect(model.layerOfHunk("h2")).toEqual({ id: "L1", order: 1, title: "L1" });
    expect(model.layerOfHunk("missing")).toBeNull();
  });

  it("counts only live files in stats but keeps stale-only groups for navigation", () => {
    const liveLayer = {
      id: "L2",
      cohort_id: "C1",
      order: 1,
      title: "L2",
      rationale: "r",
      risk: "low",
      diagram: null,
    } as unknown as Layer;
    const h = liveHunk("hl", 5, 5, 2, 1);
    const onlyStale: HydrationResult = {
      layers: [
        {
          layer: liveLayer,
          refs: [
            { ref: ref("hl", "live.ts"), live: h },
            { ref: ref("hs", "gone.ts"), live: null },
          ],
        },
      ],
      remaining: [],
      staleIds: ["hs"],
    };
    const model = buildModel(workspace(onlyStale, [diffFile("live.ts", "modified", null)]));
    const l = model.layers[0];
    expect(l?.files.map((f) => f.path)).toEqual(["live.ts", "gone.ts"]);
    expect(l?.stats.files).toBe(1);
  });
});

describe("buildModel on the sample artifact", () => {
  let sample: ChangeStackArtifactV1;
  let files: ParsedDiffFile[];
  let manifest: Awaited<ReturnType<typeof parseUnifiedDiff>>["manifest"];

  beforeAll(async () => {
    const diff = await readFixture("gateway.diff");
    const parsed = await parseUnifiedDiff(diff);
    files = parsed.files;
    manifest = parsed.manifest;
    sample = JSON.parse(await readFixture("sample.artifact.json")) as ChangeStackArtifactV1;
  });

  it("keeps the layer-core display order h_e3c6f286966c then h_7e49996fa0d9", () => {
    const model = buildModel(workspace(hydrate(sample, manifest), files, sample));
    const core = model.layers.find((l) => l.id === "layer-core");
    expect(core?.hunks.map((h) => h.hunkId)).toEqual(["h_e3c6f286966c", "h_7e49996fa0d9"]);
  });
});
