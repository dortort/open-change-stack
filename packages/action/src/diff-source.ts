import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { FileContentReader, UpstreamCallerFinder } from "@open-changestack/schema";
import { type GitHubClient, GitHubHttpError } from "./github-client.ts";

export interface DiffSource {
  readonly kind: "git" | "api";
  getDiffText(): Promise<string>;
  mergeBaseSha(): Promise<string>;
  getGitattributes(): Promise<string | null>;
  contents: FileContentReader;
  callers: UpstreamCallerFinder | null;
}

export type Exec = (
  cmd: string,
  args: string[],
  opts: { cwd: string; maxBuffer: number },
) => Promise<{ stdout: string }>;

const MiB = 1024 * 1024;
const MAX_FILE_BYTES = 1 * MiB;
const DIFF_MAX_BUFFER = 256 * MiB;
const SHOW_MAX_BUFFER = 64 * MiB;
const GREP_MAX_BUFFER = 64 * MiB;
const MAX_UPSTREAM_CALLERS = 50;
const A406_MESSAGE =
  "GitHub refused to render this pull request's diff (HTTP 406, too large). Lower max-files so such PRs are skipped, or split the PR.";

const DIFF_ARGS = [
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
];

function clampFileContent(text: string): string | null {
  if (Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) return null;
  if (text.slice(0, 8000).includes("\u0000")) return null;
  return text;
}

const execFileAsync = promisify(execFile);

const defaultExec: Exec = async (cmd, args, opts) => {
  const { stdout } = await execFileAsync(cmd, args, {
    cwd: opts.cwd,
    maxBuffer: opts.maxBuffer,
    encoding: "utf8",
  });
  return { stdout };
};

export function createGitDiffSource(o: { cwd: string; baseSha: string; headSha: string; exec?: Exec }): DiffSource {
  const exec = o.exec ?? defaultExec;
  const { cwd, baseSha, headSha } = o;
  let ensured = false;
  let mergeBase: string | null = null;

  const run = (args: string[], maxBuffer = SHOW_MAX_BUFFER): Promise<{ stdout: string }> =>
    exec("git", args, { cwd, maxBuffer });

  async function ensureCommits(): Promise<void> {
    if (ensured) return;
    for (const sha of [baseSha, headSha]) {
      try {
        await run(["cat-file", "-e", `${sha}^{commit}`]);
      } catch {
        await run(["fetch", "--no-tags", "origin", sha]);
      }
    }
    ensured = true;
  }

  async function getMergeBase(): Promise<string> {
    if (mergeBase === null) {
      await ensureCommits();
      mergeBase = (await run(["merge-base", baseSha, headSha])).stdout.trim();
    }
    return mergeBase;
  }

  async function show(ref: string, path: string): Promise<string | null> {
    try {
      const { stdout } = await run(["show", `${ref}:${path}`], SHOW_MAX_BUFFER);
      return clampFileContent(stdout);
    } catch {
      return null;
    }
  }

  const contents: FileContentReader = {
    async read(path: string, side: "base" | "head"): Promise<string | null> {
      const ref = side === "base" ? await getMergeBase() : headSha;
      return show(ref, path);
    },
  };

  const callers: UpstreamCallerFinder = {
    async find(symbols: string[], excludePaths: string[]): Promise<string[]> {
      if (symbols.length === 0) return [];
      const args = ["-c", "core.quotepath=false", "grep", "-z", "-l", "-w", "-F"];
      for (const s of symbols) args.push("-e", s);
      args.push(headSha, "--");
      let stdout: string;
      try {
        stdout = (await run(args, GREP_MAX_BUFFER)).stdout;
      } catch {
        return [];
      }
      const prefix = `${headSha}:`;
      const excluded = new Set(excludePaths);
      const paths = stdout
        .split("\0")
        .filter((l) => l !== "")
        .map((l) => (l.startsWith(prefix) ? l.slice(prefix.length) : l))
        .filter((p) => !excluded.has(p));
      paths.sort();
      return paths.slice(0, MAX_UPSTREAM_CALLERS);
    },
  };

  return {
    kind: "git",
    async getDiffText(): Promise<string> {
      await ensureCommits();
      const { stdout } = await run([...DIFF_ARGS, `${baseSha}...${headSha}`], DIFF_MAX_BUFFER);
      return stdout;
    },
    mergeBaseSha: getMergeBase,
    async getGitattributes(): Promise<string | null> {
      return show(await getMergeBase(), ".gitattributes");
    },
    contents,
    callers,
  };
}

export function createApiDiffSource(o: {
  gh: GitHubClient;
  prNumber: number;
  baseSha: string;
  headSha: string;
}): DiffSource {
  const { gh, prNumber, baseSha, headSha } = o;
  let mergeBase: string | null = null;

  async function getMergeBase(): Promise<string> {
    if (mergeBase === null) {
      mergeBase = (await gh.compare(baseSha, headSha)).merge_base_commit.sha;
    }
    return mergeBase;
  }

  const contents: FileContentReader = {
    async read(path: string, side: "base" | "head"): Promise<string | null> {
      const ref = side === "base" ? await getMergeBase() : headSha;
      const text = await gh.getFileContent(path, ref);
      return text === null ? null : clampFileContent(text);
    },
  };

  return {
    kind: "api",
    async getDiffText(): Promise<string> {
      try {
        return await gh.getPullDiff(prNumber);
      } catch (err) {
        if (err instanceof GitHubHttpError && err.status === 406) {
          throw new Error(A406_MESSAGE);
        }
        throw err;
      }
    },
    mergeBaseSha: getMergeBase,
    async getGitattributes(): Promise<string | null> {
      return gh.getFileContent(".gitattributes", await getMergeBase());
    },
    contents,
    callers: null,
  };
}
