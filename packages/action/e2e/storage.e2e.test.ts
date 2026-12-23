import { readFile } from "node:fs/promises";
import {
  createFakeGitHub,
  createFakeLlm,
  fixturePath,
  makeLargeDiff,
  readFixture,
} from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { classifySticky } from "../src/publisher.ts";
import { llmInputs, runAction } from "./harness.ts";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);

const COMBINED = JSON.stringify({
  overview: {
    headline: "Large",
    narrative: "Bulk edits.",
    risk_level: "low",
    affected_modules: [],
    breaking_risks: [],
  },
  cohorts: [{ id: "cohort-gen", order: 1, title: "Generated", intent: "Bulk" }],
  layers: [
    {
      id: "llm-bulk",
      cohort_id: "cohort-gen",
      order: 1,
      title: "Bulk",
      rationale: "r",
      risk: "low",
      diagram: null,
      hunks: [],
    },
  ],
  findings: [],
  hunk_summaries: [],
});

describe("action e2e: storage modes", () => {
  test("git-ref-only writes the ref before the comment", async () => {
    const diffText = await readFixture("gateway.diff");
    const llmOutput = await readFile(fixturePath("gateway.llm-output.json"), "utf8");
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
    });
    const llm = createFakeLlm({ responses: [llmOutput] });
    const server = await gh.listen();
    const llmServer = await llm.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: { ...llmInputs(llmServer.url), "api-only": "true", "storage-mode": "git-ref-only" },
        now: "2026-01-01T00:00:00.000Z",
      });
      expect(result.exitCode, result.stderr).toBe(0);

      const writes = gh.state.requests.filter((r) => r.method === "POST").map((r) => r.path);
      const blobIdx = writes.findIndex((p) => p.endsWith("/git/blobs"));
      const refIdx = writes.findIndex((p) => p.endsWith("/git/refs"));
      const commentIdx = writes.findIndex((p) => p.endsWith("/issues/42/comments"));
      expect(blobIdx).toBeGreaterThanOrEqual(0);
      expect(blobIdx).toBeLessThan(refIdx);
      expect(refIdx).toBeLessThan(commentIdx);
      expect(gh.state.refs.size).toBe(1);

      const body = gh.state.comments.get(42)?.[0]?.body ?? "";
      expect(body).toContain('"mode":"git-ref"');
    } finally {
      await server.close();
      await llmServer.close();
    }
  });

  test("comment-only with an oversize payload posts markdown only and warns", async () => {
    const diffText = makeLargeDiff({ files: 200, hunksPerFile: 40, linesPerHunk: 2, seed: 7 });
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 200,
          labels: [],
          title: "t",
          body: "b",
          nodeId: "n",
          diff: diffText,
        },
      },
    });
    const llm = createFakeLlm({ responses: Array.from({ length: 80 }, () => COMBINED) });
    const server = await gh.listen();
    const llmServer = await llm.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: { ...llmInputs(llmServer.url), "api-only": "true", "storage-mode": "comment-only" },
        now: "2026-01-01T00:00:00.000Z",
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("false");

      const comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      const body = comments[0]?.body ?? "";
      expect(classifySticky(body)).toBe("walkthrough");
      expect(body).not.toContain("```changestack-v1");
      expect(`${result.stdout}${result.stderr}`).toContain("without a payload");
      expect(gh.state.refs.size).toBe(0);
    } finally {
      await server.close();
      await llmServer.close();
    }
  });
});
