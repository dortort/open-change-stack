import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DIST_ENTRY = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.mjs");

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
