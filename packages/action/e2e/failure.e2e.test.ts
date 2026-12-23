import { STICKY_MARKER } from "@open-changestack/schema";
import { createFakeGitHub, createFakeLlm, readFixture } from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { llmInputs, runAction } from "./harness.ts";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);

describe("action e2e: failure", () => {
  test("two unusable LLM responses fail the run and leave the comment untouched", async () => {
    const diffText = await readFixture("gateway.diff");
    const existingBody = `${STICKY_MARKER}\n## Change Stack: prior walkthrough`;
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 7,
          labels: [],
          title: "t",
          body: "b",
          nodeId: "n",
          diff: diffText,
        },
      },
      comments: {
        42: [
          {
            id: 1,
            body: existingBody,
            user: { login: "github-actions[bot]", type: "Bot" },
            created_at: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });
    const llm = createFakeLlm({ responses: ["not json at all", "still not valid json"] });
    const server = await gh.listen();
    const llmServer = await llm.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: { ...llmInputs(llmServer.url), "api-only": "true" },
      });

      expect(result.exitCode).toBe(1);
      expect(llm.requests).toHaveLength(2);
      const comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      expect(comments[0]?.body).toBe(existingBody);

      expect(Number(result.outputs["effective-files"])).toBe(5);
      expect(Number(result.outputs["effective-lines"])).toBeGreaterThan(0);
      expect(Number(result.outputs["effective-hunks"])).toBeGreaterThan(0);
    } finally {
      await server.close();
      await llmServer.close();
    }
  });
});
