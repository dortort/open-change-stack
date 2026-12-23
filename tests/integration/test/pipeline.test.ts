import { readFile } from "node:fs/promises";
import { createGitHubClient, type IssueComment } from "@open-changestack/action/github-client";
import { type PublisherDeps, publishArtifact } from "@open-changestack/action/publisher";
import { analyze } from "@open-changestack/analyzer";
import { hydrate } from "@open-changestack/extension/hydrate";
import {
  type ChangeStackArtifactV1,
  decodeArtifact,
  extractEnvelopeFromMarkdown,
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

describe("cross-package pipeline", () => {
  test("I1: diff -> analyze -> publish -> decode -> hydrate loses no hunk", async () => {
    const diffText = await readFixture("gateway.diff");
    const diff = await parseUnifiedDiff(diffText, { isLinguistGenerated: gatewayIsLinguistGenerated });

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

    expect(analysis.mode).toBe("single");
    expect(analysis.llmCalls).toBe(1);

    const expected: ChangeStackArtifactV1 = JSON.parse(await readFixture("gateway.artifact.json"));
    expect(analysis.artifact).toEqual(expected);

    const fakeGitHub = createFakeGitHub({ owner: "acme", repo: "gateway", pulls: {} });
    const gh = createGitHubClient({
      token: "token",
      apiUrl: "http://github.test",
      owner: "acme",
      repo: "gateway",
      fetchImpl: fakeGitHub.fetch,
    });
    const deps: PublisherDeps = { gh, logger: silentLogger, serverUrl: "https://github.com" };

    const outcome = await publishArtifact(deps, {
      prNumber: 42,
      artifact: analysis.artifact,
      storageMode: "auto",
    });
    expect(outcome.tier).toBe("inline");
    expect(outcome.created).toBe(true);

    const comments = fakeGitHub.state.comments.get(42) ?? [];
    expect(comments).toHaveLength(1);
    const comment = comments[0] as IssueComment;

    const envelope = extractEnvelopeFromMarkdown(comment.body);
    expect(envelope).not.toBeNull();
    if (envelope === null || envelope.mode !== "inline") throw new Error("expected inline envelope");

    const decoded = await decodeArtifact(envelope.data);
    expect(decoded).toEqual(expected);

    const result = hydrate(decoded, diff.manifest);
    expect(result.remaining).toEqual([]);
    expect(result.staleIds).toEqual([]);
    for (const layer of result.layers) {
      for (const ref of layer.refs) {
        expect(ref.live).not.toBeNull();
      }
    }

    const uncategorized = decoded.layers.find((l) => l.id === "layer-uncategorized");
    expect(uncategorized).toBeDefined();
    const omitted = "h_d9f3faa7b960";
    expect(uncategorized?.hunks.map((h) => h.hunk_id)).toContain(omitted);

    const allRefIds = new Set<string>();
    for (const layer of decoded.layers) for (const h of layer.hunks) allRefIds.add(h.hunk_id);
    for (const id of diff.manifest.keys()) expect(allRefIds.has(id)).toBe(true);
  });
});
