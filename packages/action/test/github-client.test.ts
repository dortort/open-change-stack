import { createFakeGitHub, type FakeGitHubSeed, type IssueComment } from "@open-changestack/test-support/fake-github";
import { beforeEach, describe, expect, it } from "vitest";
import { createGitHubClient, type GitHubClient, GitHubHttpError } from "../src/github-client.ts";

const PR = 1;

function seedComments(count: number): IssueComment[] {
  return Array.from({ length: count }, (_, i) => ({
    id: 10 + i,
    body: `comment ${i}`,
    user: { login: "octocat", type: "User" },
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
  }));
}

function baseSeed(overrides: Partial<FakeGitHubSeed> = {}): FakeGitHubSeed {
  return {
    owner: "acme",
    repo: "gateway",
    pulls: {
      [PR]: {
        headSha: "head1234567",
        baseSha: "base1234567",
        mergeBaseSha: "mb1234567",
        changedFiles: 3,
        labels: ["enhancement", "changestack:force"],
        title: "A title",
        body: "A body",
        nodeId: "PR_node",
        diff: "diff --git a/x b/x\n",
      },
    },
    ...overrides,
  };
}

function makeClient(seed: FakeGitHubSeed): { client: GitHubClient; fake: ReturnType<typeof createFakeGitHub> } {
  const fake = createFakeGitHub(seed);
  const client = createGitHubClient({
    token: "secret-token",
    apiUrl: "https://api.github.com",
    owner: "acme",
    repo: "gateway",
    fetchImpl: fake.fetch,
  });
  return { client, fake };
}

describe("createGitHubClient", () => {
  let fake: ReturnType<typeof createFakeGitHub>;
  let client: GitHubClient;

  beforeEach(() => {
    const made = makeClient(baseSeed());
    fake = made.fake;
    client = made.client;
  });

  it("sends the standard headers on every request", async () => {
    await client.getPull(PR);
    const req = fake.state.requests.at(-1);
    expect(req?.headers.authorization).toBe("Bearer secret-token");
    expect(req?.headers["x-github-api-version"]).toBe("2022-11-28");
    expect(req?.headers["user-agent"]).toBe("open-changestack-action");
    expect(req?.headers.accept).toBe("application/vnd.github+json");
  });

  it("maps getPull fields", async () => {
    const pull = await client.getPull(PR);
    expect(pull).toEqual({
      number: 1,
      headSha: "head1234567",
      baseSha: "base1234567",
      changedFiles: 3,
      labels: ["enhancement", "changestack:force"],
      title: "A title",
      body: "A body",
      nodeId: "PR_node",
    });
  });

  it("requests the diff media type for getPullDiff", async () => {
    const text = await client.getPullDiff(PR);
    expect(text).toContain("diff --git");
    expect(fake.state.requests.at(-1)?.headers.accept).toBe("application/vnd.github.v3.diff");
  });

  it("throws GitHubHttpError(406) when the diff is too large", async () => {
    const made = makeClient(
      baseSeed({
        pulls: {
          [PR]: { ...baseSeed().pulls[PR], diff: { status: 406 } },
        } as FakeGitHubSeed["pulls"],
      }),
    );
    await expect(made.client.getPullDiff(PR)).rejects.toMatchObject({ status: 406 });
    await expect(made.client.getPullDiff(PR)).rejects.toBeInstanceOf(GitHubHttpError);
  });

  it("returns merge base from compare", async () => {
    const res = await client.compare("base1234567", "head1234567");
    expect(res.merge_base_commit.sha).toBe("mb1234567");
    expect(fake.state.requests.at(-1)?.path).toBe("/repos/acme/gateway/compare/base1234567...head1234567");
  });

  it("reads file content and maps 404 to null", async () => {
    const made = makeClient(baseSeed({ files: { abc: { "src/a.ts": "hello" } } }));
    expect(await made.client.getFileContent("src/a.ts", "abc")).toBe("hello");
    expect(await made.client.getFileContent("src/missing.ts", "abc")).toBeNull();
  });

  it("paginates issue comments until a short page", async () => {
    const made = makeClient(baseSeed({ comments: { [PR]: seedComments(150) } }));
    const comments = await made.client.listIssueComments(PR);
    expect(comments).toHaveLength(150);
    const pages = made.fake.state.requests.filter((r) => r.path.endsWith("/comments")).map((r) => r.query.page);
    expect(pages).toEqual(["1", "2"]);
  });

  it("creates and updates issue comments", async () => {
    const created = await client.createIssueComment(PR, "hi");
    expect(created.user).toEqual({ login: "github-actions[bot]", type: "Bot" });
    const updated = await client.updateIssueComment(created.id, "bye");
    expect(updated.body).toBe("bye");
  });

  it("creates blobs, trees and commits", async () => {
    const blob = await client.createBlob({ content: "ZGF0YQ==", encoding: "base64" });
    expect(blob.sha).toMatch(/^[0-9a-f]{40}$/);
    const tree = await client.createTree([
      { path: "changestack.v1.json.gz", mode: "100644", type: "blob", sha: blob.sha },
    ]);
    const commit = await client.createCommit({ message: "m", tree: tree.sha, parents: [] });
    expect(commit.sha).toMatch(/^[0-9a-f]{40}$/);
  });

  it("creates a ref, rejects a duplicate with 422, updates and deletes it by full name", async () => {
    const ref = "refs/changestack/pr-1/head1234567";
    await client.createRef(ref, "commitsha");
    await expect(client.createRef(ref, "commitsha")).rejects.toMatchObject({ status: 422 });
    await client.updateRef(ref, "newsha", true);
    expect(fake.state.refs.get(ref)).toBe("newsha");
    expect(
      fake.state.requests.some((r) => r.path === "/repos/acme/gateway/git/refs/changestack/pr-1/head1234567"),
    ).toBe(true);
    await client.deleteRef(ref);
    expect(fake.state.refs.has(ref)).toBe(false);
  });

  it("treats deleting an already-gone ref (422 Reference does not exist) as success", async () => {
    const ref = "refs/changestack/pr-1/deadbeef";
    await expect(client.deleteRef(ref)).resolves.toBeUndefined();
    expect(fake.state.requests.at(-1)?.method).toBe("DELETE");
  });

  it("treats a 404 on ref deletion as success", async () => {
    const made = makeClient(
      baseSeed({
        refs: { "refs/changestack/pr-1/abc": "c1" },
        failures: [{ method: "DELETE", path: /\/git\/refs\//, status: 404 }],
      }),
    );
    await expect(made.client.deleteRef("refs/changestack/pr-1/abc")).resolves.toBeUndefined();
  });

  it("still throws when ref deletion fails for another reason", async () => {
    const made422 = makeClient(
      baseSeed({
        refs: { "refs/changestack/pr-1/abc": "c1" },
        failures: [{ method: "DELETE", path: /\/git\/refs\//, status: 422 }],
      }),
    );
    await expect(made422.client.deleteRef("refs/changestack/pr-1/abc")).rejects.toMatchObject({ status: 422 });

    const made403 = makeClient(
      baseSeed({
        refs: { "refs/changestack/pr-1/abc": "c1" },
        failures: [{ method: "DELETE", path: /\/git\/refs\//, status: 403 }],
      }),
    );
    await expect(made403.client.deleteRef("refs/changestack/pr-1/abc")).rejects.toBeInstanceOf(GitHubHttpError);
  });

  it("lists matching refs across pages and returns full ref names", async () => {
    const refs: Record<string, string> = {};
    for (let i = 0; i < 120; i++) refs[`refs/changestack/pr-1/sha${String(i).padStart(3, "0")}`] = `commit${i}`;
    refs["refs/changestack/pr-2/other"] = "x";
    const made = makeClient(baseSeed({ refs }));
    const result = await made.client.listMatchingRefs("refs/changestack/pr-1/");
    expect(result).toHaveLength(120);
    expect(result.every((r) => r.startsWith("refs/changestack/pr-1/"))).toBe(true);
  });

  it("follows Link pagination over a real localhost server (port preserved)", async () => {
    const refs: Record<string, string> = {};
    for (let i = 0; i < 120; i++) refs[`refs/changestack/pr-1/sha${String(i).padStart(3, "0")}`] = `commit${i}`;
    const server = createFakeGitHub(baseSeed({ refs }));
    const { url, close } = await server.listen();
    try {
      const httpClient = createGitHubClient({ token: "t", apiUrl: url, owner: "acme", repo: "gateway" });
      const result = await httpClient.listMatchingRefs("refs/changestack/pr-1/");
      expect(result).toHaveLength(120);
    } finally {
      await close();
    }
  });
});
