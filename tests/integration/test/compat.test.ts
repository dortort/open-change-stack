import { readFile } from "node:fs/promises";
import { analyze } from "@open-changestack/analyzer";
import { parseUnifiedDiff } from "@open-changestack/schema";
import {
  createFakeLlm,
  fixturePath,
  GATEWAY_META,
  gatewayCallers,
  gatewayContents,
  gatewayIsLinguistGenerated,
  LegacyArtifactV1_0Schema,
  readFixture,
} from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { GRAMMARS_DIR } from "./helpers.ts";

describe("1.1.0 output stays backward compatible", () => {
  test("analyze output parses under the legacy v1.0 schema, with a non-empty narrative covering every key point", async () => {
    const diff = await parseUnifiedDiff(await readFixture("gateway.diff"), {
      isLinguistGenerated: gatewayIsLinguistGenerated,
    });
    const llmOutput = await readFile(fixturePath("gateway.llm-output.json"), "utf8");
    const fakeLlm = createFakeLlm({ responses: [llmOutput] });

    const analysis = await analyze({
      diff,
      snapshot: GATEWAY_META,
      contents: gatewayContents(),
      callers: gatewayCallers,
      llm: { provider: "openai-compatible", model: "fake-model", apiKey: "test-key", baseUrl: "http://llm.test/v1" },
      grammarsDir: GRAMMARS_DIR,
      fetchImpl: fakeLlm.fetch,
    });

    expect(LegacyArtifactV1_0Schema.safeParse(analysis.artifact).success).toBe(true);

    const { narrative, key_points } = analysis.artifact.overview;
    expect(narrative.length).toBeGreaterThan(0);
    expect(key_points).toBeDefined();
    expect((key_points ?? []).length).toBeGreaterThan(0);
    for (const point of key_points ?? []) expect(narrative).toContain(point);
  });
});
