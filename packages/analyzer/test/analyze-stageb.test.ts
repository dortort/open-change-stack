import { readFile } from "node:fs/promises";
import type { Logger } from "@open-changestack/schema";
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

describe("Stage B failure never aborts the run", () => {
  test("a missing grammars dir degrades to no symbols/moves but still produces a valid artifact", async () => {
    const diff = await parseUnifiedDiff(await readFile(fixturePath("gateway.diff"), "utf8"), {
      isLinguistGenerated: gatewayIsLinguistGenerated,
    });
    const fake = createFakeLlm({ responses: [await readFile(fixturePath("gateway.llm-output.json"), "utf8")] });
    const warnings: string[] = [];
    const logger: Logger = { info() {}, debug() {}, warn: (m) => warnings.push(m) };

    const result = await analyze({
      diff,
      snapshot: GATEWAY_META,
      contents: gatewayContents(),
      callers: null,
      llm: { provider: "openai-compatible", model: "fake-model", apiKey: "k", baseUrl: "http://fake/v1" },
      grammarsDir: "/nonexistent/grammars/dir",
      fetchImpl: fake.fetch,
      logger,
    });

    expect(result.artifact.schema_version).toBe("1.0");
    expect(result.mode).toBe("single");
    expect(result.artifact.semantic_moves).toEqual([]);
    expect(result.artifact.snapshot.stats.moved_lines_collapsed).toBe(0);
    expect(warnings.some((w) => w.includes("Stage B"))).toBe(true);
    expect(fake.requests.length).toBe(1);
  });
});
