import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { artifactJsonSchema, ChangeStackArtifactV1Schema, STRING_LIMITS } from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) =>
  JSON.parse(readFileSync(join(here, "..", "..", "test-support", "fixtures", name), "utf8"));
const sample = fixture("sample.artifact.json");
const sampleV1_1 = fixture("sample-v1_1.artifact.json");

describe("ChangeStackArtifactV1Schema", () => {
  it("accepts the sample fixture artifact", () => {
    const result = ChangeStackArtifactV1Schema.safeParse(sample);
    expect(result.success).toBe(true);
  });

  it("accepts the 1.1.0 sample fixture artifact", () => {
    const result = ChangeStackArtifactV1Schema.safeParse(sampleV1_1);
    expect(result.success).toBe(true);
  });

  it("applies defaults for optional discriminators", () => {
    const parsed = ChangeStackArtifactV1Schema.parse(sample);
    expect(parsed.layers[0]?.hunks[0]?.hunk_id).toMatch(/^h_[0-9a-f]{12}$/);
    expect(parsed.semantic_moves[0]?.from.side).toBe("LEFT");
  });

  it("rejects an artifact with no layers", () => {
    const broken = { ...sample, layers: [] };
    expect(ChangeStackArtifactV1Schema.safeParse(broken).success).toBe(false);
  });

  it("rejects a layer hunk ref whose id does not match the hunk id shape", () => {
    const broken = structuredClone(sample);
    broken.layers[0].hunks[0].hunk_id = "nope";
    expect(ChangeStackArtifactV1Schema.safeParse(broken).success).toBe(false);
  });

  it("rejects a non-positive line number", () => {
    const broken = structuredClone(sample);
    broken.findings[0].location.start_line = 0;
    expect(ChangeStackArtifactV1Schema.safeParse(broken).success).toBe(false);
  });

  it("rejects a similarity below the move floor", () => {
    const broken = structuredClone(sample);
    broken.semantic_moves[0].similarity = 0.5;
    expect(ChangeStackArtifactV1Schema.safeParse(broken).success).toBe(false);
  });

  it("exposes the full STRING_LIMITS table", () => {
    expect(STRING_LIMITS["overview.headline"]).toBe(140);
    expect(STRING_LIMITS["layers[].rationale"]).toBe(600);
    expect(STRING_LIMITS["semantic_moves[].summary"]).toBe(240);
    expect(STRING_LIMITS["overview.summary"]).toBe(1000);
    expect(STRING_LIMITS["overview.key_points[]"]).toBe(300);
    expect(Object.keys(STRING_LIMITS)).toHaveLength(13);
  });
});

describe("artifactJsonSchema", () => {
  it("is a draft-07 schema that requires the top-level keys", () => {
    const schema = artifactJsonSchema() as {
      $schema?: string;
      required?: string[];
    };
    expect(schema.$schema).toContain("draft-07");
    expect(schema.required).toEqual(
      expect.arrayContaining([
        "schema_version",
        "snapshot",
        "overview",
        "cohorts",
        "layers",
        "findings",
        "semantic_moves",
      ]),
    );
  });

  it("matches the committed JSON Schema snapshot", () => {
    expect(artifactJsonSchema()).toMatchSnapshot();
  });

  it("never lists the new optional keys as required", () => {
    interface SchemaNode {
      properties?: Record<string, SchemaNode>;
      items?: SchemaNode;
      required?: string[];
    }
    const schema = artifactJsonSchema() as SchemaNode;
    const overview = schema.properties?.overview;
    expect(overview?.required).not.toContain("summary");
    expect(overview?.required).not.toContain("key_points");
    const layer = schema.properties?.layers?.items;
    expect(layer?.required).not.toContain("depends_on");
    const hunkRef = layer?.properties?.hunks?.items;
    expect(hunkRef?.required).not.toContain("complexity");
  });
});
