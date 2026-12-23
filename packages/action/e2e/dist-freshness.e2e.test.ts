import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { distFreshness, rebuildActionDist } from "./harness.ts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("action e2e: dist freshness guard", () => {
  test("a missing dist entry is reported missing", () => {
    expect(distFreshness(null, 100)).toBe("missing");
  });

  test("a dist entry older than its newest source is stale", () => {
    expect(distFreshness(100, 200)).toBe("stale");
  });

  test("a dist entry at or after its newest source is fresh", () => {
    expect(distFreshness(200, 100)).toBe("fresh");
    expect(distFreshness(100, 100)).toBe("fresh");
  });
});

describe("action e2e: dist rebuild path", () => {
  let base: string | null = null;
  let worktree: string | null = null;

  afterAll(() => {
    if (worktree !== null) {
      try {
        execFileSync("git", ["worktree", "remove", "--force", worktree], { cwd: REPO_ROOT, stdio: "ignore" });
      } catch {
        // fall through to the directory removal below
      }
    }
    if (base !== null) rmSync(base, { recursive: true, force: true });
  });

  test("rebuilds a complete bundle from a fresh tree with no dist and no analyzer grammars", async () => {
    base = await mkdtemp(join(tmpdir(), "ocs-worktree-"));
    worktree = join(base, "tree");
    execFileSync("git", ["worktree", "add", "--detach", worktree, "HEAD"], { cwd: REPO_ROOT, stdio: "ignore" });
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--offline"], { cwd: worktree, stdio: "ignore" });

    const distEntry = join(worktree, "packages", "action", "dist", "index.mjs");
    const grammarsEntry = join(worktree, "packages", "action", "dist", "grammars", "web-tree-sitter.wasm");
    const analyzerGrammars = join(worktree, "packages", "analyzer", "grammars");
    expect(existsSync(distEntry), "fresh tree should have no action dist").toBe(false);
    expect(existsSync(analyzerGrammars), "fresh tree should have no analyzer grammars").toBe(false);

    rebuildActionDist({ workspaceDir: worktree });

    expect(existsSync(distEntry), "rebuild must produce dist/index.mjs").toBe(true);
    expect(existsSync(grammarsEntry), "rebuild must produce dist/grammars/*.wasm").toBe(true);
  }, 300_000);
});
