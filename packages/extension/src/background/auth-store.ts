import type { AiProvider, AiStatus, AuthScope, AuthStatus, ConfigState } from "../shared/rpc.ts";
import {
  AI_KEY,
  AUTH_KEY,
  CONFIG_KEY,
  type StoredAi,
  type StoredAuth,
  type StoredConfig,
} from "../shared/storage-keys.ts";

function buildClientId(): string | null {
  const fromEnv =
    typeof import.meta !== "undefined" && import.meta.env ? import.meta.env.VITE_GITHUB_CLIENT_ID : undefined;
  return fromEnv && fromEnv.length > 0 ? fromEnv : null;
}

export async function getAuth(): Promise<StoredAuth | null> {
  const record = await chrome.storage.local.get(AUTH_KEY);
  const value = record[AUTH_KEY];
  return value ? (value as StoredAuth) : null;
}

export async function setAuth(auth: StoredAuth): Promise<void> {
  await chrome.storage.local.set({ [AUTH_KEY]: auth });
}

export async function clearAuth(): Promise<void> {
  await chrome.storage.local.remove(AUTH_KEY);
}

export async function getToken(): Promise<string | null> {
  const auth = await getAuth();
  return auth ? auth.access_token : null;
}

export function authStatus(auth: StoredAuth | null): AuthStatus {
  if (!auth) return { signedIn: false, login: null, scopes: [], kind: null };
  return { signedIn: true, login: auth.login, scopes: auth.scopes, kind: auth.kind };
}

export interface ResolvedConfig {
  clientId: string | null;
  override: string | null;
  scope: AuthScope;
}

export async function getConfig(): Promise<ResolvedConfig> {
  const record = await chrome.storage.local.get(CONFIG_KEY);
  const stored = record[CONFIG_KEY] as Partial<StoredConfig> | undefined;
  const scope: AuthScope = stored?.scope === "public_repo" ? "public_repo" : "repo";
  const override = stored?.clientId != null && stored.clientId.length > 0 ? stored.clientId : null;
  const clientId = override ?? buildClientId();
  return { clientId, override, scope };
}

export async function setConfig(config: StoredConfig): Promise<void> {
  await chrome.storage.local.set({ [CONFIG_KEY]: config });
}

export function configState(config: ResolvedConfig): ConfigState {
  return {
    clientId: config.override,
    scope: config.scope,
    deviceFlowAvailable: config.clientId !== null && config.clientId.length > 0,
  };
}

export async function getAi(): Promise<StoredAi | null> {
  const record = await chrome.storage.local.get(AI_KEY);
  const value = record[AI_KEY];
  return value ? (value as StoredAi) : null;
}

export async function setAi(ai: StoredAi): Promise<void> {
  await chrome.storage.local.set({ [AI_KEY]: ai });
}

export function aiStatus(ai: StoredAi | null, granted: boolean): AiStatus {
  if (!ai) return { provider: null, model: null, enabled: false, hasKey: false, consented: false };
  const hasKey = ai.provider === "ollama" ? true : Boolean(ai.keys[ai.provider as Exclude<AiProvider, "ollama">]);
  const consented = ai.consented === true;
  const enabled = granted && (ai.provider === "ollama" || consented);
  return { provider: ai.provider, model: ai.model, enabled, hasKey, consented };
}
