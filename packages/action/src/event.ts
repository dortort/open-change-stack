import { readFileSync } from "node:fs";
import { InputError } from "./inputs.ts";

export interface PrEventContext {
  eventName: "pull_request" | "pull_request_target";
  action: string;
  owner: string;
  repo: string;
  prNumber: number;
  headSha: string;
  baseSha: string;
  headRepoFullName: string;
}

interface RawPullRequest {
  number?: number;
  head?: { sha?: string; repo?: { full_name?: string } | null };
  base?: { sha?: string };
}

export function readEventContext(env: NodeJS.ProcessEnv = process.env): PrEventContext {
  const eventName = env.GITHUB_EVENT_NAME;
  if (eventName !== "pull_request" && eventName !== "pull_request_target") {
    throw new InputError(
      `Unsupported event "${eventName ?? ""}": only pull_request and pull_request_target are handled`,
    );
  }

  const eventPath = env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new InputError("GITHUB_EVENT_PATH is not set");

  let payload: { action?: string; pull_request?: RawPullRequest };
  try {
    payload = JSON.parse(readFileSync(eventPath, "utf8"));
  } catch (err) {
    throw new InputError(`Failed to read event payload at ${eventPath}: ${(err as Error).message}`);
  }

  const pr = payload.pull_request;
  if (!pr || typeof pr.number !== "number") {
    throw new InputError("Event payload has no pull_request with a number");
  }

  const repository = env.GITHUB_REPOSITORY;
  if (!repository?.includes("/")) {
    throw new InputError(`GITHUB_REPOSITORY must be "owner/repo", got "${repository ?? ""}"`);
  }
  const slash = repository.indexOf("/");
  const owner = repository.slice(0, slash);
  const repo = repository.slice(slash + 1);

  return {
    eventName,
    action: payload.action ?? "",
    owner,
    repo,
    prNumber: pr.number,
    headSha: pr.head?.sha ?? "",
    baseSha: pr.base?.sha ?? "",
    headRepoFullName: pr.head?.repo?.full_name ?? "",
  };
}
