import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STICKY_MARKER } from "@open-changestack/schema";
import {
  createFakeGitHub,
  createFakeLlm,
  createFixtureRepo,
  fixturePath,
  readFixture,
} from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { llmInputs, makeTempDir, runAction } from "./harness.ts";

const GRAMMARS = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "grammars", "web-tree-sitter.wasm");

describe("action e2e: run", () => {
  test("analyzes a PR and posts an inline sticky comment", async () => {
    expect(existsSync(GRAMMARS), "dist/grammars must exist (run build first)").toBe(true);

    const repoDir = await makeTempDir("ocs-repo-");
    const { baseSha, headSha } = await createFixtureRepo(repoDir, "gateway");
    const diffText = await readFixture("gateway.diff");
    const llmOutput = await readFile(fixturePath("gateway.llm-output.json"), "utf8");

    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha,
          baseSha,
          mergeBaseSha: baseSha,
          changedFiles: 7,
          labels: [],
          title: "Add a burst allowance",
          body: "Introduces a burst field.",
          nodeId: "PR_node",
          diff: diffText,
        },
      },
    });
    const llm = createFakeLlm({ responses: [llmOutput] });
    const ghServer = await gh.listen();
    const llmServer = await llm.listen();

    try {
      const result = await runAction({
        cwd: repoDir,
        workspace: repoDir,
        apiUrl: ghServer.url,
        event: { action: "synchronize", number: 42, headSha, baseSha, headRepoFullName: "acme/gateway" },
        inputs: llmInputs(llmServer.url),
        now: "2026-01-01T00:00:00.000Z",
      });

      expect(result.exitCode, `stderr: ${result.stderr}`).toBe(0);
      expect(result.outputs.skipped).toBe("false");
      expect(result.outputs["skip-reason"]).toBe("");
      expect(Number(result.outputs["effective-hunks"])).toBeGreaterThan(0);
      expect(Number(result.outputs["effective-files"])).toBe(4);

      expect(llm.requests).toHaveLength(1);

      const comments = gh.state.comments.get(42) ?? [];
      expect(comments).toHaveLength(1);
      const body = comments[0]?.body ?? "";
      expect(body).toContain(STICKY_MARKER);
      expect(body).toContain("```changestack-v1");

      expect(result.summary).toContain("Local vs GitHub diff parity");
      const output = `${result.stdout}${result.stderr}`;
      expect(output).not.toContain("tree-sitter runtime unavailable");
      expect(output).not.toContain("Stage B failed to parse");
      expect(output).not.toContain("Stage B analysis failed");
    } finally {
      await ghServer.close();
      await llmServer.close();
    }
  });
});
