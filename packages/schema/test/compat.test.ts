import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LegacyArtifactV1_0Schema } from "../../test-support/src/legacy-v1_0-schema.ts";
import { type ChangeStackArtifactV1, ChangeStackArtifactV1Schema, hunkLabel, parseUnifiedDiff } from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "..", "..", "test-support", "fixtures");
const fixture = (name: string): ChangeStackArtifactV1 =>
  JSON.parse(readFileSync(join(fixturesDir, name), "utf8")) as ChangeStackArtifactV1;

const sample = fixture("sample.artifact.json");
const sampleV1_1 = fixture("sample-v1_1.artifact.json");
const gatewayArtifact = fixture("gateway.artifact.json");

function isLinguistGenerated(path: string): boolean {
  return path.startsWith("src/generated/");
}

describe("v1.0 / v1.1.0 compatibility", () => {
  it("the legacy schema parses a 1.1.0 artifact and strips the new keys", async () => {
    for (const art of [gatewayArtifact, sampleV1_1]) {
      const parsed = LegacyArtifactV1_0Schema.parse(art);
      expect("summary" in parsed.overview).toBe(false);
      expect("key_points" in parsed.overview).toBe(false);
      for (const layer of parsed.layers) {
        expect("depends_on" in layer).toBe(false);
        for (const ref of layer.hunks) expect("complexity" in ref).toBe(false);
      }
    }
  });

  it("the new schema parses a 1.0 artifact unchanged", () => {
    const parsed = ChangeStackArtifactV1Schema.parse(sample);
    expect(parsed).toEqual(sample);
  });

  it("rejects an unknown complexity value", () => {
    const broken = structuredClone(sampleV1_1) as unknown as {
      layers: Array<{ hunks: Array<{ complexity?: string }> }>;
    };
    const hunk = broken.layers[0]?.hunks[0];
    if (hunk) hunk.complexity = "extreme";
    expect(ChangeStackArtifactV1Schema.safeParse(broken).success).toBe(false);
  });

  it("every hunk label in sample-v1_1 prose matches a real gateway hunk label", async () => {
    const diff = await parseUnifiedDiff(readFileSync(join(fixturesDir, "gateway.diff"), "utf8"), {
      isLinguistGenerated,
    });
    const valid = new Set<string>();
    for (const hunk of diff.manifest.values()) valid.add(hunkLabel(hunk.path, hunk.coords));

    const prose: string[] = [
      sampleV1_1.overview.summary ?? "",
      sampleV1_1.overview.narrative,
      ...(sampleV1_1.overview.key_points ?? []),
      ...sampleV1_1.layers.flatMap((l) => [l.title, l.rationale, ...l.hunks.map((h) => h.note ?? "")]),
      ...sampleV1_1.findings.map((f) => f.explanation),
    ];
    const labelRe = /[\w./-]+ (?:old )?lines? \d+(?:-\d+)?/g;
    const found = prose.flatMap((text) => text.match(labelRe) ?? []);
    expect(found.length).toBeGreaterThan(0);
    for (const label of found) expect(valid, `${label} is not a real hunk label`).toContain(label);
  });
});
