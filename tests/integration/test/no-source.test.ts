import { readFile } from "node:fs/promises";
import { createGitHubClient, type IssueComment } from "@open-changestack/action/github-client";
import { type PublisherDeps, publishArtifact } from "@open-changestack/action/publisher";
import { analyze } from "@open-changestack/analyzer";
import { type LlmOutput, type Logger, parseUnifiedDiff } from "@open-changestack/schema";
import {
  createFakeGitHub,
  createFakeLlm,
  fixturePath,
  GATEWAY_META,
  gatewayCallers,
  gatewayContents,
  gatewayIsLinguistGenerated,
  readFixture,
} from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { GRAMMARS_DIR } from "./helpers.ts";

const silentLogger: Logger = { info() {}, warn() {}, debug() {} };

const QUOTE_ALLOW_LIST: string[] = [];

async function gatewayDiff() {
  return parseUnifiedDiff(await readFixture("gateway.diff"), { isLinguistGenerated: gatewayIsLinguistGenerated });
}

function sourceLines(diff: Awaited<ReturnType<typeof gatewayDiff>>): string[] {
  const lines = new Set<string>();
  for (const hunk of diff.manifest.values()) {
    for (const line of hunk.lines) {
      const trimmed = line.content.trim();
      if (trimmed.length >= 12) lines.add(trimmed);
    }
  }
  return [...lines];
}

describe("no source duplication (I2)", () => {
  test("no diff source line appears in artifact, comment or payload", async () => {
    const diff = await gatewayDiff();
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

    const fakeGitHub = createFakeGitHub({ owner: "acme", repo: "gateway", pulls: {} });
    const gh = createGitHubClient({
      token: "token",
      apiUrl: "http://github.test",
      owner: "acme",
      repo: "gateway",
      fetchImpl: fakeGitHub.fetch,
    });
    const deps: PublisherDeps = { gh, logger: silentLogger, serverUrl: "https://github.com" };
    await publishArtifact(deps, { prNumber: 42, artifact: analysis.artifact, storageMode: "auto" });

    const artifactJson = JSON.stringify(analysis.artifact);
    const comment = (fakeGitHub.state.comments.get(42) ?? [])[0] as IssueComment;
    const commentBody = comment.body;

    for (const line of sourceLines(diff)) {
      if (QUOTE_ALLOW_LIST.includes(line)) continue;
      expect(artifactJson, `artifact must not quote: ${line}`).not.toContain(line);
      expect(commentBody, `comment must not quote: ${line}`).not.toContain(line);
    }
  });

  test("Stage D strips copied source from explanations and oversize suggestions", async () => {
    const diff = await gatewayDiff();
    const quotable = sourceLines(diff).filter((l) => l.length >= 12);
    expect(quotable.length).toBeGreaterThan(3);

    const copied: string[] = [];
    for (let i = 0; i < 40; i += 1) copied.push(quotable[i % quotable.length] as string);
    const explanation = copied.join("\n");
    const suggestion = Array.from({ length: 200 }, (_, i) => `const filler_${i} = ${i};`).join("\n");

    const base: LlmOutput = JSON.parse(await readFixture("gateway.llm-output.json"));
    const tampered: LlmOutput = {
      ...base,
      findings: base.findings.map((f) => (f.id === "f-burst" ? { ...f, explanation, suggestion_code: suggestion } : f)),
    };

    const fakeLlm = createFakeLlm({ responses: [JSON.stringify(tampered)] });
    const analysis = await analyze({
      diff,
      snapshot: GATEWAY_META,
      contents: gatewayContents(),
      callers: gatewayCallers,
      llm: { provider: "openai-compatible", model: "fake-model", apiKey: "test-key", baseUrl: "http://llm.test/v1" },
      grammarsDir: GRAMMARS_DIR,
      fetchImpl: fakeLlm.fetch,
    });

    const finding = analysis.artifact.findings.find((f) => f.id === "f-burst");
    expect(finding).toBeDefined();
    if (finding === undefined) throw new Error("finding dropped");

    expect(finding.suggestion_code).toBeUndefined();
    expect(finding.explanation).toContain("[quoted code removed]");

    const distinctQuoted = [...new Set(copied)];
    let kept = 0;
    for (const line of distinctQuoted) {
      if (finding.explanation.includes(line)) kept += 1;
    }
    expect(kept).toBeLessThanOrEqual(3);
  });
});
