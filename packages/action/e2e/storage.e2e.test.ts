import { readFile } from "node:fs/promises";
import { decodeArtifact, extractEnvelopeFromMarkdown } from "@open-changestack/schema";
import {
  createFakeGitHub,
  createFakeLlm,
  type FakeLlmRequest,
  fixturePath,
  makeLargeDiff,
  readFixture,
} from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { classifySticky } from "../src/publisher.ts";
import { llmInputs, runAction } from "./harness.ts";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);

function noteRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RNG = noteRng(1337);

function randomNote(len: number): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789 ";
  let s = "";
  for (let i = 0; i < len; i++) s += chars[Math.floor(RNG() * chars.length)];
  return s;
}

function hunkIdsIn(body: unknown): string[] {
  return [...new Set(JSON.stringify(body).match(/h_[0-9a-f]{12}/g) ?? [])];
}

function leanFallbackResponse(req: FakeLlmRequest): string {
  const body = req.body as { response_format?: { json_schema?: { name?: string } } };
  const name = body.response_format?.json_schema?.name;
  const ids = hunkIdsIn(req.body);
  if (name === "map_output") {
    return JSON.stringify({
      hunk_summaries: ids.map((id) => ({ hunk_id: id, summary: randomNote(240), complexity: "high", concern: "c" })),
      findings: [],
    });
  }
  return JSON.stringify({
    overview: {
      headline: "Carry a note on every hunk",
      narrative: null,
      summary: "This pull request rewires many modules and carries a note on every hunk so the payload grows large.",
      key_points: ["Every hunk carries a per-hunk note.", "The walkthrough stays readable without the extension."],
      risk_level: "low",
      affected_modules: [],
      breaking_risks: [],
    },
    cohorts: [{ id: "cohort-1", order: 1, title: "Everything", intent: "All of it." }],
    layers: [
      {
        id: "llm-all",
        cohort_id: "cohort-1",
        order: 1,
        title: "Carry a note on every hunk",
        rationale: "Groups every hunk into one layer.",
        risk: "low",
        depends_on: null,
        diagram: null,
        hunks: ids.map((id) => ({ hunk_id: id, note: null, focus_lines: null })),
      },
    ],
    findings: [],
  });
}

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
    const llm = createFakeLlm({ responses: Array.from({ length: 120 }, () => COMBINED) });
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

  test("comment-only over the inline limit by notes embeds the lean payload inline", async () => {
    const diffText = makeLargeDiff({ files: 30, hunksPerFile: 10, linesPerHunk: 2, seed: 5 });
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 30,
          labels: [],
          title: "t",
          body: "b",
          nodeId: "n",
          diff: diffText,
        },
      },
    });
    const llm = createFakeLlm({ responses: Array.from({ length: 130 }, () => leanFallbackResponse) });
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

      const body = gh.state.comments.get(42)?.[0]?.body ?? "";
      expect(classifySticky(body)).toBe("walkthrough");
      expect(body).toContain("```changestack-v1");
      expect(`${result.stdout}${result.stderr}`).toContain(
        "The payload was over the inline limit, so hunk notes were left out of the embedded walkthrough.",
      );
      expect(gh.state.refs.size).toBe(0);

      const envelope = extractEnvelopeFromMarkdown(body);
      if (envelope?.mode !== "inline") throw new Error("expected an inline envelope");
      const decoded = await decodeArtifact(envelope.data);
      const everyHunkBare = decoded.layers.every((l) =>
        l.hunks.every((h) => h.note === undefined && h.complexity === undefined),
      );
      expect(everyHunkBare).toBe(true);
      expect(decoded.overview.summary).toBeDefined();
    } finally {
      await server.close();
      await llmServer.close();
    }
  });

  test("auto falls back to lean inline when the ref write is forbidden (403)", async () => {
    const diffText = makeLargeDiff({ files: 30, hunksPerFile: 10, linesPerHunk: 2, seed: 9 });
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 30,
          labels: [],
          title: "t",
          body: "b",
          nodeId: "n",
          diff: diffText,
        },
      },
      failures: [{ method: "POST", path: /\/git\/blobs/, status: 403 }],
    });
    const llm = createFakeLlm({ responses: Array.from({ length: 130 }, () => leanFallbackResponse) });
    const server = await gh.listen();
    const llmServer = await llm.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "synchronize", number: 42, headSha: HEAD, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: { ...llmInputs(llmServer.url), "api-only": "true", "storage-mode": "auto" },
        now: "2026-01-01T00:00:00.000Z",
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("false");

      const body = gh.state.comments.get(42)?.[0]?.body ?? "";
      expect(classifySticky(body)).toBe("walkthrough");
      expect(body).toContain("```changestack-v1");
      expect(`${result.stdout}${result.stderr}`).toContain(
        "The payload ref could not be written (HTTP 403), so the walkthrough was embedded without hunk notes.",
      );
      expect(gh.state.refs.size).toBe(0);
    } finally {
      await server.close();
      await llmServer.close();
    }
  });
});
