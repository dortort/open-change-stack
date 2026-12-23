import { readFile } from "node:fs/promises";
import type { FileContentReader } from "@open-changestack/schema";
import { parseUnifiedDiff } from "@open-changestack/schema";
import {
  createFakeLlm,
  fixturePath,
  GATEWAY_META,
  gatewayContents,
  gatewayIsLinguistGenerated,
} from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { analyze } from "../src/index.ts";
import { GRAMMARS_DIR } from "./helpers.ts";

const nullReader: FileContentReader = {
  async read() {
    return null;
  },
};
const throwingFetch = (() => {
  throw new Error("fetch should not be called");
}) as typeof fetch;

const LOCK_ONLY = `diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml
--- a/pnpm-lock.yaml
+++ b/pnpm-lock.yaml
@@ -1,1 +1,1 @@
-lockfileVersion: 1
+lockfileVersion: 2
`;

describe("analyze generated-only path", () => {
  test("makes no LLM call and produces the generated-only artifact", async () => {
    const diff = await parseUnifiedDiff(LOCK_ONLY, { isLinguistGenerated: () => false });
    const result = await analyze({
      diff,
      snapshot: GATEWAY_META,
      contents: nullReader,
      callers: null,
      llm: { provider: "anthropic", model: "claude", apiKey: "" },
      grammarsDir: GRAMMARS_DIR,
      fetchImpl: throwingFetch,
    });
    expect(result.mode).toBe("none");
    expect(result.llmCalls).toBe(0);
    expect(result.artifact.snapshot.model).toBe("none");
    expect(result.artifact.overview.headline).toBe("Lockfile and generated changes only");
    expect(result.artifact.overview.risk_level).toBe("low");
    expect(result.artifact.layers.map((l) => l.id)).toEqual(["layer-generated"]);
    const otherCohorts = result.artifact.cohorts.filter((c) => c.id === "cohort-other");
    expect(otherCohorts).toHaveLength(1);
  });
});

describe("analyze api-only callers", () => {
  test("null callers yields empty upstream_callers", async () => {
    const diff = await parseUnifiedDiff(await readFile(fixturePath("gateway.diff"), "utf8"), {
      isLinguistGenerated: gatewayIsLinguistGenerated,
    });
    const llmOutput = await readFile(fixturePath("gateway.llm-output.json"), "utf8");
    const fake = createFakeLlm({ responses: [llmOutput] });
    const result = await analyze({
      diff,
      snapshot: GATEWAY_META,
      contents: gatewayContents(),
      callers: null,
      llm: { provider: "openai-compatible", model: "fake-model", apiKey: "k", baseUrl: "http://fake/v1" },
      grammarsDir: GRAMMARS_DIR,
      fetchImpl: fake.fetch,
    });
    expect(result.artifact.overview.blast_radius.upstream_callers).toEqual([]);
    expect(result.mode).toBe("single");
  });
});
