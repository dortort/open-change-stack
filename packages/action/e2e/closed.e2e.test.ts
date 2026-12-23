import { refNameFor } from "@open-changestack/schema";
import { createFakeGitHub } from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { BASE_INPUTS, runAction } from "./harness.ts";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);

describe("action e2e: closed", () => {
  test("a closed event deletes the PR's change stack refs only", async () => {
    const prRef1 = refNameFor(42, HEAD);
    const prRef2 = refNameFor(42, "d".repeat(40));
    const otherRef = refNameFor(99, HEAD);
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 1,
          labels: [],
          title: "t",
          body: "b",
          nodeId: "n",
          diff: "",
        },
      },
      refs: { [prRef1]: "c1", [prRef2]: "c2", [otherRef]: "c3" },
    });
    const server = await gh.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "closed", number: 42, headSha: HEAD, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: BASE_INPUTS,
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("true");
      expect(result.outputs["skip-reason"]).toBe("Pull request closed");

      expect(gh.state.refs.has(prRef1)).toBe(false);
      expect(gh.state.refs.has(prRef2)).toBe(false);
      expect(gh.state.refs.has(otherRef)).toBe(true);
    } finally {
      await server.close();
    }
  });

  test("a closed cleanup succeeds when a concurrent workflow already deleted the ref", async () => {
    const prRef = refNameFor(42, HEAD);
    const gh = createFakeGitHub({
      owner: "acme",
      repo: "gateway",
      pulls: {
        42: {
          headSha: HEAD,
          baseSha: BASE,
          mergeBaseSha: BASE,
          changedFiles: 1,
          labels: [],
          title: "t",
          body: "b",
          nodeId: "n",
          diff: "",
        },
      },
      refs: { [prRef]: "c1" },
      failures: [{ method: "DELETE", path: /\/git\/refs\//, status: 422, message: "Reference does not exist" }],
    });
    const server = await gh.listen();
    try {
      const result = await runAction({
        cwd: process.cwd(),
        apiUrl: server.url,
        event: { action: "closed", number: 42, headSha: HEAD, baseSha: BASE, headRepoFullName: "acme/gateway" },
        inputs: BASE_INPUTS,
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.outputs.skipped).toBe("true");
      expect(gh.state.requests.some((r) => r.method === "DELETE")).toBe(true);
    } finally {
      await server.close();
    }
  });
});
