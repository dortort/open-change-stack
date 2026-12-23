import { readFile, writeFile } from "node:fs/promises";
import { parseUnifiedDiff } from "@open-changestack/schema";
import {
  createFakeLlm,
  fixturePath,
  GATEWAY_META,
  gatewayCallers,
  gatewayContents,
  gatewayIsLinguistGenerated,
} from "@open-changestack/test-support";
import { expect, test } from "vitest";
import { analyze } from "../src/index.ts";
import { GRAMMARS_DIR } from "./helpers.ts";

async function buildGatewayArtifact() {
  const diffText = await readFile(fixturePath("gateway.diff"), "utf8");
  const diff = await parseUnifiedDiff(diffText, { isLinguistGenerated: gatewayIsLinguistGenerated });
  const llmOutput = await readFile(fixturePath("gateway.llm-output.json"), "utf8");
  const fake = createFakeLlm({ responses: [llmOutput] });
  const result = await analyze({
    diff,
    snapshot: GATEWAY_META,
    contents: gatewayContents(),
    callers: gatewayCallers,
    llm: {
      provider: "openai-compatible",
      model: GATEWAY_META.model,
      apiKey: "test-key",
      baseUrl: "http://fake-llm.test/v1",
    },
    prContext: { title: "Add a burst allowance", body: "Introduce a burst field across the limiter." },
    grammarsDir: GRAMMARS_DIR,
    fetchImpl: fake.fetch,
  });
  return result;
}

test("gateway.artifact.json matches Stage D output for gateway.diff + gateway.llm-output.json", async () => {
  const result = await buildGatewayArtifact();
  const serialized = `${JSON.stringify(result.artifact, null, 2)}\n`;

  if (process.env.OCS_WRITE_FIXTURES === "1") {
    await writeFile(fixturePath("gateway.artifact.json"), serialized);
    return;
  }

  const expected = JSON.parse(await readFile(fixturePath("gateway.artifact.json"), "utf8"));
  expect(result.artifact).toEqual(expected);
  expect(result.mode).toBe("single");
  expect(result.llmCalls).toBe(1);
});

test("gateway Stage D output is deterministic", async () => {
  const a = await buildGatewayArtifact();
  const b = await buildGatewayArtifact();
  expect(JSON.stringify(a.artifact)).toBe(JSON.stringify(b.artifact));
});
