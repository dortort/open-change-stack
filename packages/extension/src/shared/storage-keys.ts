export const AUTH_KEY = "auth";
export const CONFIG_KEY = "config";
export const AI_KEY = "ai";
export const DEVICE_FLOW_KEY = "deviceFlow";
export const UI_KEY = "ui";
export const DIFF_UI_KEY = "ui:diff";

export interface StoredDiffUi {
  mode: "unified" | "split";
}

export interface PrCoords {
  owner: string;
  repo: string;
  number: number;
}

export function draftsKey(c: PrCoords, headSha: string): string {
  return `${c.owner}/${c.repo}#${c.number}@${headSha}`;
}

export function viewedKey(c: PrCoords): string {
  return `viewed:${c.owner}/${c.repo}#${c.number}`;
}

export interface StoredAuth {
  kind: "oauth" | "pat";
  access_token: string;
  login: string;
  avatar_url: string;
  scopes: string[];
  created_at: string;
}

export interface StoredConfig {
  clientId: string | null;
  scope: "repo" | "public_repo";
}

export interface StoredAi {
  provider: "openai" | "anthropic" | "gemini" | "ollama";
  model: string;
  keys: { openai?: string; anthropic?: string; gemini?: string };
  consented: boolean;
}

export interface StoredUi {
  focusMode: boolean;
}

export interface Draft {
  id: string;
  hunkId: string;
  layerId: string;
  path: string;
  side: "LEFT" | "RIGHT";
  startLine: number;
  endLine: number;
  body: string;
  suggestion: string | null;
  findingId: string | null;
  createdAt: string;
}
