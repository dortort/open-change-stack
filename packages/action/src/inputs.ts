import * as core from "@actions/core";
import type { LlmConfig, LlmProviderId } from "@open-changestack/schema";
import type { LowerBoundConfig } from "./gate.ts";

export interface ActionInputs {
  githubToken: string;
  llm: LlmConfig;
  storageMode: "auto" | "comment-only" | "git-ref-only";
  apiOnly: boolean;
  maxFiles: number;
  gate: LowerBoundConfig;
  commentOnSkip: boolean;
}

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

const PROVIDERS = ["openai", "anthropic", "gemini", "openai-compatible"] as const;
const STORAGE_MODES = ["auto", "comment-only", "git-ref-only"] as const;
const THRESHOLD_LOGICS = ["any", "all"] as const;

function parseEnum<T extends string>(name: string, raw: string, allowed: readonly T[], fallback: T): T {
  if (raw === "") return fallback;
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  throw new InputError(`Input ${name} must be one of ${allowed.join(", ")}, got "${raw}"`);
}

function parseBoolean(name: string, raw: string, fallback: boolean): boolean {
  if (raw === "") return fallback;
  if (raw === "true" || raw === "True" || raw === "TRUE") return true;
  if (raw === "false" || raw === "False" || raw === "FALSE") return false;
  throw new InputError(`Input ${name} must be a boolean (true/false), got "${raw}"`);
}

function parseInteger(name: string, raw: string, fallback: number, minimum: number): number {
  if (raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new InputError(`Input ${name} must be a non-negative integer, got "${raw}"`);
  const n = Number(raw);
  if (n < minimum) throw new InputError(`Input ${name} must be >= ${minimum}, got "${raw}"`);
  return n;
}

export function readInputs(get: (name: string) => string = core.getInput): ActionInputs {
  const githubToken = get("github-token");
  if (githubToken !== "") core.setSecret(githubToken);

  const provider = parseEnum<LlmProviderId>("llm-provider", get("llm-provider"), PROVIDERS, "anthropic");

  const modelRaw = get("llm-model");
  const model = modelRaw === "" ? "claude-sonnet-4-6" : modelRaw;

  const apiKey = get("llm-api-key");
  if (apiKey !== "") core.setSecret(apiKey);

  const baseUrl = get("llm-base-url");
  if (baseUrl !== "" && !URL.canParse(baseUrl)) {
    throw new InputError(`Input llm-base-url must be a valid URL or empty, got "${baseUrl}"`);
  }

  const llm: LlmConfig = {
    provider,
    model,
    apiKey,
    ...(baseUrl !== "" ? { baseUrl } : {}),
  };

  const storageMode = parseEnum("storage-mode", get("storage-mode"), STORAGE_MODES, "auto");
  const apiOnly = parseBoolean("api-only", get("api-only"), false);
  const maxFiles = parseInteger("max-files", get("max-files"), 250, 1);
  const commentOnSkip = parseBoolean("comment-on-skip", get("comment-on-skip"), false);

  const forceLabel = get("force-label").trim();
  const gate: LowerBoundConfig = {
    minChangedLines: parseInteger("min-changed-lines", get("min-changed-lines"), 0, 0),
    minFiles: parseInteger("min-files", get("min-files"), 0, 0),
    minHunks: parseInteger("min-hunks", get("min-hunks"), 0, 0),
    logic: parseEnum("min-threshold-logic", get("min-threshold-logic"), THRESHOLD_LOGICS, "any"),
    alwaysRunPaths: get("always-run-paths")
      .split("\n")
      .map((p) => p.trim())
      .filter((p) => p !== ""),
    forceLabel: forceLabel === "" ? "changestack:force" : forceLabel,
  };

  return { githubToken, llm, storageMode, apiOnly, maxFiles, gate, commentOnSkip };
}
