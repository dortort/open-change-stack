import {
  type ChangeStackArtifactV1,
  hunkLabel,
  type Layer,
  type LayerHunkRef,
  type ParsedDiffFile,
  type ParsedHunk,
  parseUnifiedDiff,
} from "@open-changestack/schema";
import { readFixture } from "@open-changestack/test-support";
import { beforeAll, describe, expect, it } from "vitest";
import type { WorkspaceData } from "../src/content/loader.ts";
import { type HydrationResult, hydrate } from "../src/shared/hydrate.ts";
import { buildModel, statsLine } from "../src/ui/model.ts";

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

describe("buildModel reference fields on sample-v1_1", () => {
  let sample: ChangeStackArtifactV1;
  let files: ParsedDiffFile[];
  let manifest: Awaited<ReturnType<typeof parseUnifiedDiff>>["manifest"];

  beforeAll(async () => {
    const parsed = await parseUnifiedDiff(await readFixture("gateway.diff"));
    files = parsed.files;
    manifest = parsed.manifest;
    sample = JSON.parse(await readFixture("sample-v1_1.artifact.json")) as ChangeStackArtifactV1;
  });

  it("populates dependsOn with the referenced layer sorted by order", () => {
    const model = buildModel(workspace(hydrate(sample, manifest), files, sample));
    const core = model.layers.find((l) => l.id === "layer-core");
    expect(core?.dependsOn).toEqual([{ id: "layer-policy", order: 1, title: "Rate limit policy model" }]);
    const policy = model.layers.find((l) => l.id === "layer-policy");
    expect(policy?.dependsOn).toEqual([]);
  });

  it("carries per-hunk complexity and nulls it on the generated layer", () => {
    const model = buildModel(workspace(hydrate(sample, manifest), files, sample));
    const byId = new Map(model.layers.flatMap((l) => l.hunks.map((h) => [h.hunkId, h])));
    expect(byId.get("h_5d294a9d3784")?.complexity).toBe("high");
    expect(byId.get("h_e3c6f286966c")?.complexity).toBe("medium");
    expect(byId.get("h_7e49996fa0d9")?.complexity).toBe("low");
    for (const h of model.layers.find((l) => l.id === "layer-generated")?.hunks ?? []) {
      expect(h.complexity).toBeNull();
    }
  });

  it("labels each live hunk with its hunk label", () => {
    const model = buildModel(workspace(hydrate(sample, manifest), files, sample));
    const store = model.layers.flatMap((l) => l.hunks).find((h) => h.hunkId === "h_e3c6f286966c");
    expect(store?.hunk).not.toBeNull();
    if (store?.hunk) expect(store.label).toBe(hunkLabel(store.hunk.path, store.hunk.coords));
    expect(store?.label).toBe("src/limiter/store.ts lines 7-20");
  });

  it("exposes every finding in artifact order", () => {
    const model = buildModel(workspace(hydrate(sample, manifest), files, sample));
    expect(model.findings?.map((f) => f.id)).toEqual(["finding-burst"]);
  });
});

describe("statsLine", () => {
  it("pluralises the file count and formats additions and deletions", () => {
    expect(statsLine({ files: 1, additions: 2, deletions: 0 })).toBe("1 file · +2 −0");
    expect(statsLine({ files: 2, additions: 5, deletions: 1 })).toBe("2 files · +5 −1");
  });
});

describe("buildModel dependsOn filtering", () => {
  const mkLayer = (id: string, order: number, dependsOn: string[] | undefined): Layer =>
    ({
      id,
      cohort_id: "C1",
      order,
      title: `Title ${order}`,
      rationale: "r",
      risk: "low",
      diagram: null,
      depends_on: dependsOn,
    }) as unknown as Layer;

  const ref = (hunk_id: string): LayerHunkRef => ({ hunk_id, file: "x.ts" }) as unknown as LayerHunkRef;
  const liveHunk = (id: string): ParsedHunk =>
    ({
      id,
      path: "x.ts",
      coords: { path: "x.ts", newStart: 1, newLines: 2, oldStart: 1, oldLines: 2 },
    }) as unknown as ParsedHunk;

  it("excludes self and unknown ids, keeps present layers sorted by order", () => {
    const l1 = mkLayer("one", 1, []);
    const l2 = mkLayer("two", 2, []);
    const l3 = mkLayer("three", 3, ["three", "missing", "two", "one"]);
    const hydration: HydrationResult = {
      layers: [l1, l2, l3].map((layer) => ({
        layer,
        refs: [{ ref: ref(`h-${layer.id}`), live: liveHunk(`h-${layer.id}`) }],
      })),
      remaining: [],
      staleIds: [],
    };
    const model = buildModel(
      workspace(hydration, [
        { path: "x.ts", status: "modified", oldPath: null, isBinary: false } as unknown as ParsedDiffFile,
      ]),
    );
    const three = model.layers.find((l) => l.id === "three");
    expect(three?.dependsOn).toEqual([
      { id: "one", order: 1, title: "Title 1" },
      { id: "two", order: 2, title: "Title 2" },
    ]);
  });
});
