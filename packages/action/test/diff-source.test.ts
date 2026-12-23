import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseUnifiedDiff } from "@open-changestack/schema";
import { createFixtureRepo, GATEWAY_SHAS } from "@open-changestack/test-support";
import { createFakeGitHub } from "@open-changestack/test-support/fake-github";
import { afterAll, describe, expect, it } from "vitest";
import { createApiDiffSource, createGitDiffSource } from "../src/diff-source.ts";
import { linguistGeneratedMatcher } from "../src/gitattributes.ts";
import { createGitHubClient } from "../src/github-client.ts";

const COMMIT_ENV = {
  GIT_AUTHOR_NAME: "T",
  GIT_AUTHOR_EMAIL: "t@t.test",
  GIT_AUTHOR_DATE: "2026-01-01T00:00:00 +0000",
  GIT_COMMITTER_NAME: "T",
  GIT_COMMITTER_EMAIL: "t@t.test",
  GIT_COMMITTER_DATE: "2026-01-01T00:00:00 +0000",
};

const dirs: string[] = [];
function tmp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}
function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, env: { ...process.env, ...COMMIT_ENV }, encoding: "utf8" });
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe("createGitDiffSource", () => {
  it("parses the gateway fixture repo with the merge-base .gitattributes", async () => {
    const dir = tmp("ocs-git-");
    await createFixtureRepo(dir, "gateway");
    const source = createGitDiffSource({ cwd: dir, baseSha: GATEWAY_SHAS.base, headSha: GATEWAY_SHAS.head });
    expect(source.kind).toBe("git");
    expect(await source.mergeBaseSha()).toBe(GATEWAY_SHAS.base);

    const attributes = await source.getGitattributes();
    expect(attributes).toContain("src/generated/** linguist-generated");

    const isLinguistGenerated = linguistGeneratedMatcher(attributes);
    const diff = await parseUnifiedDiff(await source.getDiffText(), { isLinguistGenerated });
    expect(diff.manifest.size).toBe(7);

    const byPath = new Map(diff.files.map((f) => [f.path, f]));
    expect(byPath.get("pnpm-lock.yaml")?.isGenerated).toBe(true);
    expect(byPath.get("public/vendor.min.js")?.isGenerated).toBe(true);
    expect(byPath.get("src/generated/client.ts")?.isGenerated).toBe(true);
    expect(byPath.get("src/limiter/store.ts")?.isGenerated).toBe(false);
  });

  it("reads file contents at the right sides and returns null for missing files", async () => {
    const dir = tmp("ocs-git-");
    await createFixtureRepo(dir, "gateway");
    const source = createGitDiffSource({ cwd: dir, baseSha: GATEWAY_SHAS.base, headSha: GATEWAY_SHAS.head });
    expect(await source.contents.read("src/auth.ts", "base")).toContain("validateSession");
    expect(await source.contents.read("src/middleware/auth.ts", "head")).toContain("validateSession");
    expect(await source.contents.read("does/not/exist.ts", "head")).toBeNull();
  });

  it("pins git defaults so hostile repo config cannot change the diff", async () => {
    const dir = tmp("ocs-git-");
    await createFixtureRepo(dir, "gateway");
    const opts = { cwd: dir, baseSha: GATEWAY_SHAS.base, headSha: GATEWAY_SHAS.head };
    const clean = await createGitDiffSource(opts).getDiffText();

    git(dir, ["config", "diff.noprefix", "true"]);
    git(dir, ["config", "diff.mnemonicPrefix", "true"]);
    git(dir, ["config", "diff.suppressBlankEmpty", "true"]);
    git(dir, ["config", "core.quotepath", "false"]);
    git(dir, ["config", "diff.external", "/bin/echo"]);
    const hostile = await createGitDiffSource(opts).getDiffText();

    expect(hostile).toBe(clean);
  });

  it("reads .gitattributes at the merge base, ignoring a head-only linguist rule", async () => {
    const dir = tmp("ocs-git-attrs-");
    git(dir, ["init", "-q", "--object-format=sha1", "-b", "main"]);
    git(dir, ["config", "commit.gpgsign", "false"]);
    await mkdir(join(dir, "gen"), { recursive: true });
    writeFileSync(join(dir, "gen", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(dir, ".gitattributes"), "*.ts text=auto\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "base"]);
    const baseSha = git(dir, ["rev-parse", "HEAD"]).trim();

    writeFileSync(join(dir, "gen", "x.ts"), "export const x = 2;\n");
    writeFileSync(join(dir, ".gitattributes"), "*.ts text=auto\ngen/** linguist-generated\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "head"]);
    const headSha = git(dir, ["rev-parse", "HEAD"]).trim();

    const source = createGitDiffSource({ cwd: dir, baseSha, headSha });
    const attributes = await source.getGitattributes();
    expect(attributes).not.toContain("linguist-generated");
    expect(linguistGeneratedMatcher(attributes)("gen/x.ts")).toBe(false);
  });

  it("finds upstream callers via git grep and excludes changed paths", async () => {
    const dir = tmp("ocs-git-callers-");
    git(dir, ["init", "-q", "--object-format=sha1", "-b", "main"]);
    git(dir, ["config", "commit.gpgsign", "false"]);
    writeFileSync(join(dir, "caller.ts"), "import { consumeToken } from './store';\nconsumeToken();\n");
    writeFileSync(join(dir, "store.ts"), "export function consumeToken() {}\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "base"]);
    const sha = git(dir, ["rev-parse", "HEAD"]).trim();
    const source = createGitDiffSource({ cwd: dir, baseSha: sha, headSha: sha });
    const callers = await source.callers?.find(["consumeToken"], ["store.ts"]);
    expect(callers).toEqual(["caller.ts"]);
    expect(await source.callers?.find([], [])).toEqual([]);
  });

  it("returns literal (unquoted) caller paths for special filenames, even with quotepath on", async () => {
    const dir = tmp("ocs-git-quote-");
    git(dir, ["init", "-q", "--object-format=sha1", "-b", "main"]);
    git(dir, ["config", "commit.gpgsign", "false"]);
    git(dir, ["config", "core.quotepath", "true"]);

    await mkdir(join(dir, "src"), { recursive: true });
    const names = ["src/café.ts", "src/a b.ts", "src/a\tb.ts", 'src/a"b.ts'];
    try {
      writeFileSync(join(dir, "src/a\nb.ts"), "consumeToken\n");
      names.push("src/a\nb.ts");
    } catch {
      // filesystem does not allow newlines in names; skip that case
    }
    for (const name of names) writeFileSync(join(dir, name), "consumeToken\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "base"]);
    const sha = git(dir, ["rev-parse", "HEAD"]).trim();

    const source = createGitDiffSource({ cwd: dir, baseSha: sha, headSha: sha });
    const callers = await source.callers?.find(["consumeToken"], []);
    expect(new Set(callers)).toEqual(new Set(names));

    const excluded = await source.callers?.find(["consumeToken"], ["src/café.ts"]);
    expect(excluded).not.toContain("src/café.ts");
    expect(excluded).toHaveLength(names.length - 1);
  });
});

describe("createApiDiffSource", () => {
  function client(seed: Parameters<typeof createFakeGitHub>[0]) {
    const fake = createFakeGitHub(seed);
    return createGitHubClient({
      token: "t",
      apiUrl: "https://api.github.com",
      owner: "acme",
      repo: "gateway",
      fetchImpl: fake.fetch,
    });
  }

  const baseSeed = {
    owner: "acme",
    repo: "gateway",
    pulls: {
      42: {
        headSha: "head42",
        baseSha: "base42",
        mergeBaseSha: "mb42",
        changedFiles: 2,
        labels: [],
        title: "t",
        body: "b",
        nodeId: "n",
        diff: "diff --git a/x b/x\n",
      },
    },
    files: {
      mb42: { ".gitattributes": "src/generated/** linguist-generated\n", "src/a.ts": "base body" },
      head42: { "src/a.ts": "head body" },
    },
  };

  it("serves the diff, merge base, contents and gitattributes over the API", async () => {
    const source = createApiDiffSource({ gh: client(baseSeed), prNumber: 42, baseSha: "base42", headSha: "head42" });
    expect(source.kind).toBe("api");
    expect(source.callers).toBeNull();
    expect(await source.getDiffText()).toContain("diff --git");
    expect(await source.mergeBaseSha()).toBe("mb42");
    expect(await source.contents.read("src/a.ts", "base")).toBe("base body");
    expect(await source.contents.read("src/a.ts", "head")).toBe("head body");
    expect(await source.getGitattributes()).toContain("linguist-generated");
  });

  it("returns null for a file over 1 MiB or with a NUL byte, like the git source", async () => {
    const seed = {
      ...baseSeed,
      files: {
        mb42: {
          ".gitattributes": "",
          "vendor/bundle.js": "x".repeat(1024 * 1024 + 1),
          "assets/logo.png": "PNG\u0000\u0000binary",
        },
        head42: {
          "vendor/bundle.js": "x".repeat(1024 * 1024 + 1),
          "assets/logo.png": "PNG\u0000\u0000binary",
        },
      },
    };
    const source = createApiDiffSource({ gh: client(seed), prNumber: 42, baseSha: "base42", headSha: "head42" });
    expect(await source.contents.read("vendor/bundle.js", "base")).toBeNull();
    expect(await source.contents.read("vendor/bundle.js", "head")).toBeNull();
    expect(await source.contents.read("assets/logo.png", "head")).toBeNull();
  });

  it("maps a 406 diff to the max-files guidance error", async () => {
    const seed = { ...baseSeed, pulls: { 42: { ...baseSeed.pulls[42], diff: { status: 406 } } } };
    const source = createApiDiffSource({ gh: client(seed), prNumber: 42, baseSha: "base42", headSha: "head42" });
    await expect(source.getDiffText()).rejects.toThrow(/HTTP 406, too large/);
  });
});
