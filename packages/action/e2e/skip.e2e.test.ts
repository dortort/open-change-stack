import { STICKY_MARKER } from "@open-changestack/schema";
import { createFakeGitHub, createFakeLlm, readFixture } from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { classifySticky } from "../src/publisher.ts";
import { BASE_INPUTS, llmInputs, runAction } from "./harness.ts";

const BASE = "b".repeat(40);
const HEAD1 = "a".repeat(40);
const HEAD2 = "c".repeat(40);

function apiInputs(extra: Record<string, string>): Record<string, string> {
  return { ...BASE_INPUTS, "api-only": "true", "llm-base-url": "http://127.0.0.1:9/v1", ...extra };
}

const LOCK_ONLY_DIFF = `diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml
--- a/pnpm-lock.yaml
+++ b/pnpm-lock.yaml
@@ -1,1 +1,2 @@
-lockfileVersion: 1
+lockfileVersion: 2
+added: true
`;

describe("action e2e: skip", () => {
  test("below threshold posts no comment", async () => {
    const diffText = await readFixture("gateway.diff");
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD1,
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
    const server = await gh.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD1, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: apiInputs({ "min-files": "100" }),
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("true");
      expect(result.outputs["skip-reason"]).toContain("Below configured lower bound");
      expect(gh.state.comments.get(42) ?? []).toHaveLength(0);

      expect(result.summary).toContain("## Stage 0 gate");
      expect(result.summary).toContain("Below configured lower bound");
      const stats = /- Effective: (\d+) files, (\d+) lines, (\d+) hunks \((\d+) ignored\)/.exec(result.summary);
      expect(stats, result.summary).not.toBeNull();
      expect(Number(stats?.[1])).toBe(Number(result.outputs["effective-files"]));
      expect(Number(stats?.[2])).toBe(Number(result.outputs["effective-lines"]));
      expect(Number(stats?.[3])).toBe(Number(result.outputs["effective-hunks"]));
      expect(Number(stats?.[1])).toBeGreaterThan(0);
      expect(Number(stats?.[3])).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });

  test("a gate skip that fails while posting the notice keeps the measured gate metrics", async () => {
    const diffText = await readFixture("gateway.diff");
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD1,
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
      failures: [{ method: "POST", path: /\/issues\/42\/comments$/, status: 403 }],
    });
    const server = await gh.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD1, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: apiInputs({ "min-files": "100", "comment-on-skip": "true" }),
      });
      expect(result.exitCode).toBe(1);
      expect(Number(result.outputs["effective-files"])).toBeGreaterThan(0);
      expect(Number(result.outputs["effective-lines"])).toBeGreaterThan(0);
      expect(Number(result.outputs["effective-hunks"])).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });

  test("a max-files skip notice does not tell the user to add the force label", async () => {
    const diffText = await readFixture("gateway.diff");
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD1,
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
    const server = await gh.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD1, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: apiInputs({ "max-files": "1", "comment-on-skip": "true" }),
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs["skip-reason"]).toContain("above max-files");
      const comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      const body = comments[0]?.body ?? "";
      expect(classifySticky(body)).toBe("skip-notice");
      expect(body).not.toContain("label to run the analysis anyway");
      expect(body).toContain("Raise `max-files` or split the pull request to analyze it.");
    } finally {
      await server.close();
    }
  });

  test("an existing walkthrough is superseded on skip", async () => {
    const diffText = await readFixture("gateway.diff");
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD1,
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
            body: `${STICKY_MARKER}\n## Change Stack: older walkthrough`,
            user: { login: "github-actions[bot]", type: "Bot" },
            created_at: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });
    const server = await gh.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD1, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: apiInputs({ "min-files": "100" }),
      });
      expect(result.exitCode, result.stderr).toBe(0);
      const comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      expect(classifySticky(comments[0]?.body ?? "")).toBe("superseded");
      expect(comments[0]?.body).toContain(HEAD1.slice(0, 7));
    } finally {
      await server.close();
    }
  });

  test("comment-on-skip posts a notice and re-renders it for a new head", async () => {
    const diffText = await readFixture("gateway.diff");
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD1,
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
    const server = await gh.listen();
    try {
      const first = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD1, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: apiInputs({ "min-files": "100", "comment-on-skip": "true" }),
      });
      expect(first.exitCode, first.stderr).toBe(0);
      let comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      expect(classifySticky(comments[0]?.body ?? "")).toBe("skip-notice");
      expect(comments[0]?.body).toContain(HEAD1.slice(0, 7));

      const pull = gh.state.pulls[42];
      if (pull) pull.headSha = HEAD2;
      const second = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD2, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: apiInputs({ "min-files": "100", "comment-on-skip": "true" }),
      });
      expect(second.exitCode, second.stderr).toBe(0);
      comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      expect(classifySticky(comments[0]?.body ?? "")).toBe("skip-notice");
      expect(comments[0]?.body).toContain(HEAD2.slice(0, 7));
    } finally {
      await server.close();
    }
  });

  test("lockfile-only PR with no thresholds takes the generated-only path", async () => {
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD1,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 1,
          labels: [],
          title: "deps",
          body: "bump",
          nodeId: "n",
          diff: LOCK_ONLY_DIFF,
        },
      },
    });
    const llm = createFakeLlm({ responses: [] });
    const server = await gh.listen();
    const llmServer = await llm.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD1, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: { ...llmInputs(llmServer.url), "api-only": "true" },
        now: "2026-01-01T00:00:00.000Z",
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("false");
      expect(llm.requests).toHaveLength(0);
      const comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      expect(comments[0]?.body).toContain("```changestack-v1");
    } finally {
      await server.close();
      await llmServer.close();
    }
  });
});
