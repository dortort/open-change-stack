import type { ParsedHunk } from "@open-changestack/schema";
import { type ChangeStackArtifactV1, parseUnifiedDiff } from "@open-changestack/schema";
import { readFixture } from "@open-changestack/test-support";
import { beforeAll, describe, expect, it } from "vitest";
import { hunkContains, hydrate, mapThreads } from "../src/shared/hydrate.ts";
import type { ReviewThread } from "../src/shared/rpc.ts";

let manifest: Awaited<ReturnType<typeof parseUnifiedDiff>>["manifest"];
let sample: ChangeStackArtifactV1;

beforeAll(async () => {
  const diff = await readFixture("gateway.diff");
  manifest = (await parseUnifiedDiff(diff)).manifest;
  sample = JSON.parse(await readFixture("sample.artifact.json")) as ChangeStackArtifactV1;
});

function clone(): ChangeStackArtifactV1 {
  return JSON.parse(JSON.stringify(sample)) as ChangeStackArtifactV1;
}

describe("hydrate", () => {
  it("links every artifact ref to its live hunk", () => {
    const result = hydrate(sample, manifest);
    for (const { refs } of result.layers) {
      for (const { ref, live } of refs) {
        if (manifest.has(ref.hunk_id)) expect(live?.id).toBe(ref.hunk_id);
        else expect(live).toBeNull();
      }
    }
  });

  it("I1: live hunks missing from the artifact land in Remaining changes", () => {
    const artifact = clone();
    const generated = artifact.layers.find((l) => l.id === "layer-generated");
    if (!generated) throw new Error("fixture missing generated layer");
    const dropped = generated.hunks.pop();
    if (!dropped) throw new Error("generated layer had no hunks");
    const result = hydrate(artifact, manifest);
    expect(result.remaining.map((h) => h.id)).toContain(dropped.hunk_id);
  });

  it("reports artifact ids missing from the live diff as stale, sorted and unique", () => {
    const artifact = clone();
    const layer = artifact.layers[0];
    if (!layer) throw new Error("no layers");
    layer.hunks.push({ hunk_id: "h_ffffffffffff", file: "ghost.ts" });
    const result = hydrate(artifact, manifest);
    expect(result.staleIds).toContain("h_ffffffffffff");
    expect([...result.staleIds]).toEqual([...result.staleIds].sort());
  });
});

describe("hunkContains (exported for wave 2, AA67)", () => {
  const h = {
    coords: { newStart: 10, newLines: 5, oldStart: 20, oldLines: 3 },
  } as unknown as ParsedHunk;

  it("tests the RIGHT range [newStart, newStart+newLines-1]", () => {
    expect(hunkContains(h, "RIGHT", 10)).toBe(true);
    expect(hunkContains(h, "RIGHT", 14)).toBe(true);
    expect(hunkContains(h, "RIGHT", 15)).toBe(false);
    expect(hunkContains(h, "RIGHT", 9)).toBe(false);
  });

  it("tests the LEFT range [oldStart, oldStart+oldLines-1]", () => {
    expect(hunkContains(h, "LEFT", 20)).toBe(true);
    expect(hunkContains(h, "LEFT", 22)).toBe(true);
    expect(hunkContains(h, "LEFT", 23)).toBe(false);
  });
});

describe("mapThreads", () => {
  function hunkFromLayer(): { id: string; path: string; line: number; layerId: string } {
    const result = hydrate(sample, manifest);
    for (const { layer, refs } of result.layers) {
      for (const { live } of refs) {
        if (live && live.coords.newLines > 0) {
          return { id: live.id, path: live.path, line: live.coords.newStart, layerId: layer.id };
        }
      }
    }
    throw new Error("no live hunk with new-side lines");
  }

  function thread(overrides: Partial<ReviewThread>): ReviewThread {
    return {
      id: "T1",
      isResolved: false,
      isOutdated: false,
      path: "src/limiter/store.ts",
      line: 1,
      startLine: null,
      diffSide: "RIGHT",
      startDiffSide: null,
      comments: [{ id: "c1", body: "hi", author: "octocat", createdAt: "2026-01-01T00:00:00Z", url: "u" }],
      ...overrides,
    };
  }

  it("places a RIGHT thread on the layer that references the containing hunk", () => {
    const target = hunkFromLayer();
    const result = hydrate(sample, manifest);
    const mapped = mapThreads([thread({ path: target.path, line: target.line, diffSide: "RIGHT" })], result, manifest);
    expect(mapped[0]?.hunkId).toBe(target.id);
    expect(mapped[0]?.layerId).toBe(target.layerId);
  });

  it("maps a renamed-file LEFT thread by the current path and old-side range", () => {
    const result = hydrate(sample, manifest);
    let leftTarget: { path: string; oldPath: string; line: number; id: string } | null = null;
    for (const hunk of manifest.values()) {
      if (hunk.oldPath !== null && hunk.oldPath !== hunk.path && hunk.coords.oldLines > 0) {
        leftTarget = { path: hunk.path, oldPath: hunk.oldPath, line: hunk.coords.oldStart, id: hunk.id };
        break;
      }
    }
    if (!leftTarget) throw new Error("no renamed-file hunk");
    expect(leftTarget.path).not.toBe(leftTarget.oldPath);
    const mapped = mapThreads(
      [thread({ path: leftTarget.path, line: leftTarget.line, diffSide: "LEFT" })],
      result,
      manifest,
    );
    expect(mapped[0]?.hunkId).toBe(leftTarget.id);
    expect(mapped[0]?.layerId).not.toBeNull();
  });

  it("sends outdated and line-less threads to the outdated bucket", () => {
    const result = hydrate(sample, manifest);
    const mapped = mapThreads(
      [thread({ id: "a", isOutdated: true }), thread({ id: "b", line: null })],
      result,
      manifest,
    );
    expect(mapped[0]).toMatchObject({ layerId: null, hunkId: null });
    expect(mapped[1]).toMatchObject({ layerId: null, hunkId: null });
  });

  it("sends a thread with no containing hunk to the outdated bucket", () => {
    const result = hydrate(sample, manifest);
    const mapped = mapThreads([thread({ path: "does/not/exist.ts", line: 9999 })], result, manifest);
    expect(mapped[0]).toMatchObject({ layerId: null, hunkId: null });
  });
});
