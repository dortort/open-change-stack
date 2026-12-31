import { readFile } from "node:fs/promises";
import { createGitHubClient, type IssueComment } from "@open-changestack/action/github-client";
import { type PublisherDeps, publishArtifact } from "@open-changestack/action/publisher";
import { analyze } from "@open-changestack/analyzer";
import {
  type ChangeStackArtifactV1,
  decodeArtifact,
  type LlmOutput,
  type Logger,
  parseUnifiedDiff,
} from "@open-changestack/schema";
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

function stringValues(value: unknown, out: string[]): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringValues(item, out);
  else if (value !== null && typeof value === "object")
    for (const item of Object.values(value)) stringValues(item, out);
  return out;
}

function makeGh(fetchImpl: typeof fetch) {
  return createGitHubClient({
    token: "token",
    apiUrl: "http://github.test",
    owner: "acme",
    repo: "gateway",
    fetchImpl,
  });
}

describe("no source duplication (I2)", () => {
  test("no diff source line appears in the artifact string values, comment or ref blob", async () => {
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

    const inlineGitHub = createFakeGitHub({ owner: "acme", repo: "gateway", pulls: {} });
    const inlineDeps: PublisherDeps = {
      gh: makeGh(inlineGitHub.fetch),
      logger: silentLogger,
      serverUrl: "https://github.com",
    };
    const inlineOutcome = await publishArtifact(inlineDeps, {
      prNumber: 42,
      artifact: analysis.artifact,
      storageMode: "auto",
    });
    expect(inlineOutcome.tier).toBe("inline");
    const comment = (inlineGitHub.state.comments.get(42) ?? [])[0] as IssueComment;
    const commentBody = comment.body;

    const refGitHub = createFakeGitHub({ owner: "acme", repo: "gateway", pulls: {} });
    const refDeps: PublisherDeps = {
      gh: makeGh(refGitHub.fetch),
      logger: silentLogger,
      serverUrl: "https://github.com",
    };
    const refOutcome = await publishArtifact(refDeps, {
      prNumber: 42,
      artifact: analysis.artifact,
      storageMode: "git-ref-only",
    });
    expect(refOutcome.tier).toBe("git-ref");
    const blobContent = [...refGitHub.state.blobs.values()][0];
    expect(blobContent, "git-ref publish must write exactly one blob").toBeDefined();
    const blobArtifact: ChangeStackArtifactV1 = await decodeArtifact(blobContent as string);

    const artifactValues = stringValues(analysis.artifact, []);
    const blobValues = stringValues(blobArtifact, []);

    for (const line of sourceLines(diff)) {
      if (QUOTE_ALLOW_LIST.includes(line)) continue;
      for (const value of artifactValues) expect(value, `artifact must not quote: ${line}`).not.toContain(line);
      for (const value of blobValues) expect(value, `ref blob must not quote: ${line}`).not.toContain(line);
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

  test("the joint quote guard caps quoted lines across the summary, key points, narrative and comment", async () => {
    const diff = await gatewayDiff();
    const candidates = sourceLines(diff).filter((l) => l.length >= 12 && !l.includes("  "));
    const chosen: string[] = [];
    for (const line of candidates) {
      if (chosen.some((c) => c.includes(line) || line.includes(c))) continue;
      chosen.push(line);
      if (chosen.length === 5) break;
    }
    expect(chosen).toHaveLength(5);

    const base: LlmOutput = JSON.parse(await readFixture("gateway.llm-output.json"));
    const tampered: LlmOutput = {
      ...base,
      overview: {
        ...base.overview,
        narrative: null,
        summary: `${chosen[0]}\n${chosen[1]}`,
        key_points: [chosen[2] as string, chosen[3] as string, chosen[4] as string],
      },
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

    const github = createFakeGitHub({ owner: "acme", repo: "gateway", pulls: {} });
    const outcome = await publishArtifact(
      { gh: makeGh(github.fetch), logger: silentLogger, serverUrl: "https://github.com" },
      { prNumber: 42, artifact: analysis.artifact, storageMode: "auto" },
    );
    expect(outcome.tier).toBe("inline");
    const commentBody = ((github.state.comments.get(42) ?? [])[0] as IssueComment).body;

    const overview = analysis.artifact.overview;
    const combined = [overview.summary ?? "", ...(overview.key_points ?? []), overview.narrative].join("\n");
    const countMaximal = (text: string): number => {
      const present = chosen.filter((q) => text.includes(q));
      return present.filter((q) => !present.some((o) => o !== q && o.includes(q))).length;
    };
    expect(countMaximal(combined)).toBeLessThanOrEqual(3);
    expect(countMaximal(commentBody)).toBeLessThanOrEqual(3);
    expect(overview.narrative).toContain("[quoted code removed]");
    // The comment escapes markdown brackets, so the marker appears as \[quoted code removed\].
    expect(commentBody).toContain("quoted code removed");
  });
});
