import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createFixtureRepo } from "../src/git-repo.ts";

const execFileAsync = promisify(execFile);
const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

const dir = await mkdtemp(join(tmpdir(), "ocs-gateway-"));
try {
  const { baseSha, headSha } = await createFixtureRepo(dir, "gateway");
  const args = [
    "-c",
    "core.quotepath=true",
    "-c",
    "diff.suppressBlankEmpty=false",
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-relative",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--diff-algorithm=myers",
    "--unified=3",
    "--find-renames=50%",
    "--no-color",
    `${baseSha}...${headSha}`,
  ];
  const { stdout } = await execFileAsync("git", args, { cwd: dir, maxBuffer: 256 * 1024 * 1024 });
  await writeFile(join(FIXTURES_DIR, "gateway.diff"), stdout);
  console.log(`baseSha=${baseSha}`);
  console.log(`headSha=${headSha}`);
  console.log(`Wrote ${join(FIXTURES_DIR, "gateway.diff")} (${stdout.length} chars)`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
