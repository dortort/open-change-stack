import { execFile } from "node:child_process";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

const FIXED_DATE = "2026-01-01T00:00:00 +0000";
const COMMIT_ENV = {
  GIT_AUTHOR_NAME: "Open Change Stack Fixture",
  GIT_AUTHOR_EMAIL: "fixture@open-changestack.test",
  GIT_AUTHOR_DATE: FIXED_DATE,
  GIT_COMMITTER_NAME: "Open Change Stack Fixture",
  GIT_COMMITTER_EMAIL: "fixture@open-changestack.test",
  GIT_COMMITTER_DATE: FIXED_DATE,
} as const;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    env: { ...process.env, ...COMMIT_ENV },
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

async function clearTrackedTree(dir: string): Promise<void> {
  const entries = await readdir(dir);
  for (const entry of entries) {
    if (entry === ".git") continue;
    await rm(join(dir, entry), { recursive: true, force: true });
  }
}

async function commitTree(dir: string, treeDir: string, message: string): Promise<string> {
  await clearTrackedTree(dir);
  await cp(treeDir, dir, { recursive: true });
  await git(dir, ["add", "-A"]);
  await git(dir, ["-c", "commit.gpgsign=false", "commit", "-m", message]);
  return (await git(dir, ["rev-parse", "HEAD"])).trim();
}

export async function createFixtureRepo(
  dir: string,
  fixture: "gateway",
): Promise<{ baseSha: string; headSha: string }> {
  await mkdir(dir, { recursive: true });
  await git(dir, ["-c", "init.defaultBranch=main", "init", "-q", "--object-format=sha1"]);
  await git(dir, ["config", "core.autocrlf", "false"]);
  await git(dir, ["config", "commit.gpgsign", "false"]);

  const baseDir = join(FIXTURES_DIR, fixture, "base");
  const headDir = join(FIXTURES_DIR, fixture, "head");

  const baseSha = await commitTree(dir, baseDir, `${fixture}: base`);
  const headSha = await commitTree(dir, headDir, `${fixture}: head`);
  return { baseSha, headSha };
}
