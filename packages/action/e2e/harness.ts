import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKSPACE_DIR = resolve(PACKAGE_DIR, "..", "..");

export const ACTION_YML = join(WORKSPACE_DIR, "action.yml");

export function readRunsMain(actionYmlPath: string = ACTION_YML): string {
  const text = readFileSync(actionYmlPath, "utf8");
  const runsIndex = text.search(/^runs:\s*$/m);
  const section = runsIndex === -1 ? text : text.slice(runsIndex);
  const match = /^\s+main:\s*["']?([^"'\n]+?)["']?\s*$/m.exec(section);
  if (!match?.[1]) throw new Error(`action.yml at ${actionYmlPath} declares no runs.main`);
  return match[1];
}

export const DIST_ENTRY = resolve(WORKSPACE_DIR, readRunsMain());
const DIST_GRAMMARS_ENTRY = join(dirname(DIST_ENTRY), "grammars", "web-tree-sitter.wasm");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

export function newestMtimeMs(paths: string[]): number {
  let newest = 0;
  for (const p of paths) {
    if (!existsSync(p)) continue;
    const files = statSync(p).isDirectory() ? walk(p) : [p];
    for (const f of files) newest = Math.max(newest, statSync(f).mtimeMs);
  }
  return newest;
}

export function bundleSources(): string[] {
  return [
    join(PACKAGE_DIR, "src"),
    join(PACKAGE_DIR, "package.json"),
    join(PACKAGE_DIR, "rollup.config.mjs"),
    join(WORKSPACE_DIR, "packages", "schema", "src"),
    join(WORKSPACE_DIR, "packages", "schema", "package.json"),
    join(WORKSPACE_DIR, "packages", "analyzer", "src"),
    join(WORKSPACE_DIR, "packages", "analyzer", "package.json"),
    join(WORKSPACE_DIR, "pnpm-lock.yaml"),
  ];
}

export function distFreshness(
  distEntryMtimeMs: number | null,
  newestSourceMtimeMs: number,
): "missing" | "stale" | "fresh" {
  if (distEntryMtimeMs === null) return "missing";
  return newestSourceMtimeMs > distEntryMtimeMs ? "stale" : "fresh";
}

export function rebuildActionDist(opts: { workspaceDir?: string } = {}): void {
  execFileSync("pnpm", ["--filter", "@open-changestack/action...", "run", "build"], {
    cwd: opts.workspaceDir ?? WORKSPACE_DIR,
    stdio: "inherit",
  });
}

let distChecked = false;

export function ensureFreshDist(): void {
  if (distChecked) return;
  distChecked = true;
  const distPresent = existsSync(DIST_ENTRY) && existsSync(DIST_GRAMMARS_ENTRY);
  const distMtimeMs = distPresent ? statSync(DIST_ENTRY).mtimeMs : null;
  if (distFreshness(distMtimeMs, newestMtimeMs(bundleSources())) === "fresh") return;
  rebuildActionDist();
}

export function resolveExitCode(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  return signal !== null ? 128 : 0;
}

export interface EventPayload {
  action: string;
  number: number;
  headSha: string;
  baseSha: string;
  headRepoFullName: string;
  baseRepoFullName?: string;
  eventName?: "pull_request" | "pull_request_target";
}

const DEFAULT_BASE_REPO = "acme/gateway";

export interface RunOptions {
  cwd: string;
  workspace?: string;
  apiUrl: string;
  serverUrl?: string;
  event: EventPayload;
  inputs: Record<string, string>;
  now?: string;
  pathOverride?: string;
}

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  outputs: Record<string, string>;
  summary: string;
}

export async function makeTempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

function parseOutputs(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^(.+?)<<(ghadelimiter_\S+)$/.exec(lines[i] ?? "");
    if (!match) continue;
    const name = match[1] as string;
    const delimiter = match[2] as string;
    const value: string[] = [];
    i += 1;
    while (i < lines.length && lines[i] !== delimiter) {
      value.push(lines[i] as string);
      i += 1;
    }
    out[name] = value.join("\n");
  }
  return out;
}

export async function runAction(opts: RunOptions): Promise<RunResult> {
  ensureFreshDist();
  const runDir = await makeTempDir("ocs-run-");
  const eventPath = join(runDir, "event.json");
  const outputPath = join(runDir, "github_output");
  const summaryPath = join(runDir, "step_summary");

  const repository = opts.event.baseRepoFullName ?? DEFAULT_BASE_REPO;
  await writeFile(
    eventPath,
    JSON.stringify({
      action: opts.event.action,
      pull_request: {
        number: opts.event.number,
        head: { sha: opts.event.headSha, repo: { full_name: opts.event.headRepoFullName } },
        base: { sha: opts.event.baseSha, repo: { full_name: repository } },
      },
    }),
  );
  await writeFile(outputPath, "");
  await writeFile(summaryPath, "");

  const env: NodeJS.ProcessEnv = {
    PATH: opts.pathOverride ?? process.env.PATH,
    HOME: process.env.HOME,
    GITHUB_EVENT_NAME: opts.event.eventName ?? "pull_request",
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_REPOSITORY: repository,
    GITHUB_API_URL: opts.apiUrl,
    GITHUB_SERVER_URL: opts.serverUrl ?? "https://github.com",
    GITHUB_OUTPUT: outputPath,
    GITHUB_STEP_SUMMARY: summaryPath,
    ...(opts.workspace !== undefined ? { GITHUB_WORKSPACE: opts.workspace } : {}),
    ...(opts.now !== undefined ? { OCS_NOW: opts.now } : {}),
  };
  for (const [key, value] of Object.entries(opts.inputs)) {
    env[`INPUT_${key.toUpperCase()}`] = value;
  }

  const result = await new Promise<RunResult>((resolve, reject) => {
    const child = spawn(process.execPath, [DIST_ENTRY], { cwd: opts.cwd, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => {
      stdout += c.toString();
    });
    child.stderr.on("data", (c) => {
      stderr += c.toString();
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({ exitCode: resolveExitCode(code, signal), stdout, stderr, outputs: {}, summary: "" });
    });
  });

  const outputContent = await readFile(outputPath, "utf8");
  const summary = await readFile(summaryPath, "utf8");
  return { ...result, outputs: parseOutputs(outputContent), summary };
}

export const BASE_INPUTS: Record<string, string> = {
  "github-token": "test-token",
  "llm-provider": "openai-compatible",
  "llm-model": "fake-model",
  "llm-api-key": "test-key",
};

export function llmInputs(llmUrl: string): Record<string, string> {
  return { ...BASE_INPUTS, "llm-base-url": `${llmUrl}/v1` };
}
