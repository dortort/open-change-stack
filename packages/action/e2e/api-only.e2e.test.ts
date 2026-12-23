import { existsSync } from "node:fs";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createFakeGitHub, createFakeLlm, fixturePath, readFixture } from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { llmInputs, makeTempDir, runAction } from "./harness.ts";

const BASE = "b".repeat(40);
const HEAD1 = "a".repeat(40);
const HEAD2 = "c".repeat(40);

async function gitStub(): Promise<{ binDir: string; logPath: string }> {
  const binDir = await makeTempDir("ocs-bin-");
  const logPath = join(binDir, "git-calls.log");
  const script = `#!/bin/sh\necho "git $@" >> "$(dirname "$0")/git-calls.log"\nexit 0\n`;
  await writeFile(join(binDir, "git"), script);
  await chmod(join(binDir, "git"), 0o755);
  return { binDir, logPath };
}

describe("action e2e: api-only (fork safety)", () => {
  test("never spawns git and reads the diff from the API", async () => {
    const diffText = await readFixture("gateway.diff");
    const llmOutput = await readFile(fixturePath("gateway.llm-output.json"), "utf8");
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        7: {
          headSha: HEAD1,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 7,
          labels: [],
          title: "fork pr",
          body: "body",
          nodeId: "n",
          diff: diffText,
        },
      },
    });
    const llm = createFakeLlm({ responses: [llmOutput] });
    const server = await gh.listen();
    const llmServer = await llm.listen();
    const { binDir, logPath } = await gitStub();
    const emptyCwd = await makeTempDir("ocs-empty-");

    try {
      const result = await runAction({
        cwd: emptyCwd,
        apiUrl: server.url,
        event: {
          action: "synchronize",
          number: 7,
          headSha: HEAD1,
          baseSha: BASE,
          headRepoFullName: "fork/gateway",
          baseRepoFullName: "acme/gateway",
        },
        inputs: { ...llmInputs(llmServer.url), "api-only": "true" },
        now: "2026-01-01T00:00:00.000Z",
        pathOverride: binDir,
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("false");
      expect(existsSync(logPath), "git must not be spawned in api-only mode").toBe(false);
      const comments = gh.state.comments.get(7) ?? [];
      expect(comments).toHaveLength(1);

      const paths = gh.state.requests.map((r) => r.path);
      expect(paths.length).toBeGreaterThan(0);
      for (const p of paths) expect(p.startsWith("/repos/acme/gateway/"), p).toBe(true);
      expect(paths.some((p) => p.startsWith("/repos/fork/"))).toBe(false);
    } finally {
      await server.close();
      await llmServer.close();
    }
  });

  test("a head that moves between the two reads skips without writes", async () => {
    const diffText = await readFixture("gateway.diff");
    let pullReads = 0;
    const requests: string[] = [];
    const srv = createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`);
      const accept = String(req.headers.accept ?? "");
      const url = req.url ?? "";
      if (/\/pulls\/7$/.test(url) && req.method === "GET" && accept.includes("diff")) {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(diffText);
        return;
      }
      if (/\/pulls\/7$/.test(url) && req.method === "GET") {
        pullReads += 1;
        const sha = pullReads === 1 ? HEAD1 : HEAD2;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            number: 7,
            head: { sha },
            base: { sha: BASE },
            changed_files: 7,
            labels: [],
            title: "t",
            body: "b",
            node_id: "n",
          }),
        );
        return;
      }
      if (/\/compare\//.test(url) && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ merge_base_commit: { sha: BASE } }));
        return;
      }
      if (/\/contents\//.test(url) && req.method === "GET") {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "Not Found" }));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: `unhandled ${req.method} ${url}` }));
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const { port } = srv.address() as AddressInfo;
    const { binDir, logPath } = await gitStub();
    const emptyCwd = await makeTempDir("ocs-empty-");

    try {
      const result = await runAction({
        cwd: emptyCwd,
        apiUrl: `http://127.0.0.1:${port}`,
        event: {
          action: "synchronize",
          number: 7,
          headSha: HEAD1,
          baseSha: BASE,
          headRepoFullName: "fork/gateway",
          baseRepoFullName: "acme/gateway",
        },
        inputs: { ...llmInputs("http://127.0.0.1:9"), "api-only": "true" },
        pathOverride: binDir,
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("true");
      expect(result.outputs["skip-reason"]).toContain("head moved");
      expect(pullReads).toBe(2);
      expect(existsSync(logPath)).toBe(false);
      const writes = requests.filter((r) => /^(POST|PATCH|PUT|DELETE)/.test(r));
      expect(writes).toEqual([]);

      expect(requests.length).toBeGreaterThan(0);
      for (const r of requests) expect(r.includes("/repos/acme/gateway/"), r).toBe(true);
      expect(requests.some((r) => r.includes("/repos/fork/"))).toBe(false);
    } finally {
      await new Promise<void>((resolve, reject) => srv.close((e) => (e ? reject(e) : resolve())));
    }
  });

  test("a stale-head diff above max-files still skips for head moved, without writes (AA49)", async () => {
    const diffText = await readFixture("gateway.diff");
    let pullReads = 0;
    const requests: string[] = [];
    const srv = createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`);
      const accept = String(req.headers.accept ?? "");
      const url = req.url ?? "";
      if (/\/pulls\/7$/.test(url) && req.method === "GET" && accept.includes("diff")) {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(diffText);
        return;
      }
      if (/\/pulls\/7$/.test(url) && req.method === "GET") {
        pullReads += 1;
        const sha = pullReads === 1 ? HEAD1 : HEAD2;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            number: 7,
            head: { sha },
            base: { sha: BASE },
            changed_files: 2,
            labels: [],
            title: "t",
            body: "b",
            node_id: "n",
          }),
        );
        return;
      }
      if (/\/compare\//.test(url) && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ merge_base_commit: { sha: BASE } }));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: `unhandled ${req.method} ${url}` }));
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const { port } = srv.address() as AddressInfo;
    const { binDir, logPath } = await gitStub();
    const emptyCwd = await makeTempDir("ocs-empty-");

    try {
      const result = await runAction({
        cwd: emptyCwd,
        apiUrl: `http://127.0.0.1:${port}`,
        event: {
          action: "synchronize",
          number: 7,
          headSha: HEAD1,
          baseSha: BASE,
          headRepoFullName: "fork/gateway",
          baseRepoFullName: "acme/gateway",
        },
        inputs: { ...llmInputs("http://127.0.0.1:9"), "api-only": "true", "max-files": "2" },
        pathOverride: binDir,
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("true");
      expect(result.outputs["skip-reason"]).toContain("head moved");
      expect(result.outputs["skip-reason"]).not.toContain("max-files");
      expect(pullReads).toBe(2);
      expect(existsSync(logPath)).toBe(false);
      const writes = requests.filter((r) => /^(POST|PATCH|PUT|DELETE)/.test(r));
      expect(writes).toEqual([]);
    } finally {
      await new Promise<void>((resolve, reject) => srv.close((e) => (e ? reject(e) : resolve())));
    }
  });
});
