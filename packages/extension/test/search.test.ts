import { type ChangeStackArtifactV1, parseUnifiedDiff } from "@open-changestack/schema";
import { readFixture } from "@open-changestack/test-support";
import { beforeAll, describe, expect, it } from "vitest";
import { type HydrationResult, hydrate } from "../src/shared/hydrate.ts";
import { buildSearchDocs, createSearchIndex, searchDocs } from "../src/shared/search.ts";

let docs: ReturnType<typeof buildSearchDocs>;

beforeAll(async () => {
  const manifest = (await parseUnifiedDiff(await readFixture("gateway.diff"))).manifest;
  const sample = JSON.parse(await readFixture("sample.artifact.json")) as ChangeStackArtifactV1;
  docs = buildSearchDocs(sample, hydrate(sample, manifest));
});

describe("buildSearchDocs", () => {
  it("creates layer, finding and file documents", () => {
    const kinds = new Set(docs.map((d) => d.kind));
    expect(kinds).toContain("layer");
    expect(kinds).toContain("finding");
    expect(kinds).toContain("file");
  });

  it("gives every file document a layer id and hunk id", () => {
    for (const doc of docs.filter((d) => d.kind === "file")) {
      expect(doc.layerId).toBeTruthy();
      expect(doc.hunkId).toBeTruthy();
    }
  });
});

describe("search", () => {
  it("finds a layer by title", () => {
    const index = createSearchIndex(docs);
    const results = searchDocs(index, "policy");
    expect(results.some((d) => d.kind === "layer" && d.layerId === "layer-policy")).toBe(true);
  });

  it("finds a file by path prefix", () => {
    const index = createSearchIndex(docs);
    const results = searchDocs(index, "store");
    expect(results.some((d) => d.kind === "file" && d.title.includes("store.ts"))).toBe(true);
  });

  it("finds a finding by title text", () => {
    const index = createSearchIndex(docs);
    const results = searchDocs(index, "burst");
    expect(results.some((d) => d.kind === "finding")).toBe(true);
  });

  it("returns nothing for an empty query", () => {
    const index = createSearchIndex(docs);
    expect(searchDocs(index, "   ")).toEqual([]);
  });

  it("finds a file by a word from its hunk note", () => {
    const index = createSearchIndex(docs);
    const results = searchDocs(index, "consumeToken");
    expect(results.some((d) => d.kind === "file" && d.title.includes("store.ts"))).toBe(true);
  });
});

describe("hunk-note search targeting", () => {
  it("opens the hunk whose note matched, not the file's first hunk", () => {
    const hydration = {
      layers: [
        {
          layer: { id: "L1", title: "L1", rationale: "r" },
          refs: [{ ref: { file: "src/app.ts", hunk_id: "h1", note: "alpha handler setup" } }],
        },
        {
          layer: { id: "L2", title: "L2", rationale: "r" },
          refs: [{ ref: { file: "src/app.ts", hunk_id: "h2", note: "zebra teardown logic" } }],
        },
      ],
      remaining: [],
      staleIds: [],
    } as unknown as HydrationResult;
    const noteDocs = buildSearchDocs({ findings: [] } as unknown as ChangeStackArtifactV1, hydration);
    const results = searchDocs(createSearchIndex(noteDocs), "zebra");
    expect(results[0]?.hunkId).toBe("h2");
    expect(results[0]?.layerId).toBe("L2");
  });

  it("gives a path query rows with distinct titles", () => {
    const live = (id: string, newStart: number, newLines: number) => ({
      id,
      path: "src/app.ts",
      coords: { path: "src/app.ts", oldStart: newStart, oldLines: newLines, newStart, newLines },
    });
    const hydration = {
      layers: [
        {
          layer: { id: "L1", title: "L1", rationale: "r" },
          refs: [{ ref: { file: "src/app.ts", hunk_id: "h1", note: "alpha" }, live: live("h1", 1, 3) }],
        },
        {
          layer: { id: "L2", title: "L2", rationale: "r" },
          refs: [{ ref: { file: "src/app.ts", hunk_id: "h2", note: "zebra" }, live: live("h2", 20, 4) }],
        },
      ],
      remaining: [],
      staleIds: [],
    } as unknown as HydrationResult;
    const pathDocs = buildSearchDocs({ findings: [] } as unknown as ChangeStackArtifactV1, hydration);
    const titles = searchDocs(createSearchIndex(pathDocs), "app.ts").map((d) => d.title);
    expect(titles.length).toBeGreaterThan(1);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
