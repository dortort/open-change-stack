import {
  type AiProvider,
  POPUP_ONLY_TYPES,
  providerNeedsConsent,
  type RpcEnvelope,
  type RpcError,
  type RpcRequest,
  type RpcResult,
} from "../shared/rpc.ts";
import { DEVICE_FLOW_KEY } from "../shared/storage-keys.ts";
import { askAi } from "./ask-ai.ts";
import {
  aiStatus,
  authStatus,
  clearAuth,
  configState,
  getAi,
  getAuth,
  getConfig,
  getToken,
  setAi,
  setAuth,
  setConfig,
} from "./auth-store.ts";
import { DeviceFlowController, type DeviceFlowSession } from "./device-flow.ts";
import * as gql from "./graphql.ts";
import { GraphQlError } from "./graphql.ts";
import * as rest from "./rest.ts";
import { GhHttpError } from "./rest.ts";

const boundFetch: typeof fetch = (...args) => fetch(...args);

const PROVIDER_ORIGIN: Record<AiProvider, string> = {
  openai: "https://api.openai.com/*",
  anthropic: "https://api.anthropic.com/*",
  gemini: "https://generativelanguage.googleapis.com/*",
  ollama: "http://localhost:11434/*",
};

async function providerGranted(ai: { provider: AiProvider } | null): Promise<boolean> {
  if (!ai) return false;
  return chrome.permissions.contains({ origins: [PROVIDER_ORIGIN[ai.provider]] });
}

const deviceFlow = new DeviceFlowController({
  fetchImpl: (...args) => fetch(...args),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  persist: async (snapshot) => {
    if (snapshot === null) await chrome.storage.session.remove(DEVICE_FLOW_KEY);
    else await chrome.storage.session.set({ [DEVICE_FLOW_KEY]: snapshot });
  },
  onSignedIn: setAuth,
  openUrl: async (url) => {
    await chrome.tabs.create({ url, active: true });
  },
});

let resumed = false;
async function ensureResumed(): Promise<void> {
  if (resumed) return;
  resumed = true;
  const record = await chrome.storage.session.get(DEVICE_FLOW_KEY);
  const session = record[DEVICE_FLOW_KEY] as DeviceFlowSession | undefined;
  if (session) deviceFlow.resume(session);
}

export function checkSender(
  sender: chrome.runtime.MessageSender,
  runtimeId: string,
  isPopupOnly: boolean,
): RpcError | null {
  if (sender.id !== runtimeId) {
    return { code: "FORBIDDEN_SENDER", message: "Unknown sender" };
  }
  if (isPopupOnly) {
    const fromExtensionPage =
      sender.tab === undefined && (sender.url ?? "").startsWith(`chrome-extension://${runtimeId}/`);
    if (!fromExtensionPage)
      return { code: "FORBIDDEN_SENDER", message: "This action is only allowed from the extension popup" };
  }
  return null;
}

export function validateFileContents(path: string, ref: string): RpcError | null {
  const bad = (message: string): RpcError => ({ code: "BAD_REQUEST", message });
  if (path.length < 1 || path.length > 1024) return bad("path length out of range");
  if (path.includes("\0")) return bad("path contains NUL");
  if (path.includes("\\")) return bad("path contains a backslash");
  if (path.startsWith("/")) return bad("path is absolute");
  if (path.split("/").some((s) => s === "." || s === "..")) return bad("path contains a relative segment");
  if (!/^[0-9a-f]{7,40}$/.test(ref.toLowerCase())) return bad("ref is not a commit sha");
  return null;
}

function toRpcError(err: unknown): RpcError {
  if (err instanceof GhHttpError) {
    const code = err.status === 401 || err.status === 403 ? "UNAUTHENTICATED" : "HTTP";
    return { code, message: err.message };
  }
  if (err instanceof GraphQlError) return { code: "GRAPHQL", message: err.message };
  if (err instanceof TypeError) return { code: "NETWORK", message: err.message };
  return { code: "INTERNAL", message: err instanceof Error ? err.message : String(err) };
}

async function requireToken(): Promise<string> {
  const token = await getToken();
  if (!token) throw new GhHttpError(401, "Sign in to GitHub to continue");
  return token;
}

async function dispatch(req: RpcRequest): Promise<unknown> {
  await ensureResumed();
  switch (req.type) {
    case "auth.status":
      return authStatus(await getAuth());
    case "auth.deviceFlow.state":
      return deviceFlow.getState();
    case "auth.deviceFlow.start": {
      const config = await getConfig();
      return deviceFlow.start(req.scope, config.clientId);
    }
    case "auth.deviceFlow.cancel":
      return deviceFlow.cancel();
    case "auth.deviceFlow.open":
      return deviceFlow.open();
    case "auth.pat.set": {
      const res = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${req.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      });
      if (!res.ok) throw new GhHttpError(res.status, "Token is not valid");
      const scopeHeader = res.headers.get("x-oauth-scopes");
      const scopes = scopeHeader ? scopeHeader.split(", ").filter((s) => s.length > 0) : [];
      const user = (await res.json()) as { login?: string; avatar_url?: string };
      await setAuth({
        kind: "pat",
        access_token: req.token,
        login: String(user.login ?? ""),
        avatar_url: String(user.avatar_url ?? ""),
        scopes,
        created_at: new Date().toISOString(),
      });
      return authStatus(await getAuth());
    }
    case "auth.signOut":
      await clearAuth();
      return authStatus(null);
    case "config.get":
      return configState(await getConfig());
    case "config.set":
      await setConfig({ clientId: req.clientId, scope: req.scope });
      return configState(await getConfig());
    case "gh.pull":
      return rest.getPull({ fetchImpl: boundFetch, token: await getToken() }, req.owner, req.repo, req.number);
    case "gh.diff":
      return {
        text: await rest.getPullDiff(
          { fetchImpl: boundFetch, token: await getToken() },
          req.owner,
          req.repo,
          req.number,
        ),
      };
    case "gh.stickyEnvelope":
      return {
        envelope: await rest.getStickyEnvelope(
          { fetchImpl: boundFetch, token: await getToken() },
          req.owner,
          req.repo,
          req.number,
        ),
      };
    case "gh.blob":
      return {
        base64: await rest.getBlob({ fetchImpl: boundFetch, token: await getToken() }, req.owner, req.repo, req.sha),
      };
    case "gh.fileContents": {
      const invalid = validateFileContents(req.path, req.ref);
      if (invalid) throw invalid;
      return {
        text: await rest.getFileContents(
          { fetchImpl: boundFetch, token: await getToken() },
          req.owner,
          req.repo,
          req.path,
          req.ref,
        ),
      };
    }
    case "gh.prState":
      return gql.getPrState({ fetchImpl: boundFetch, token: await requireToken() }, req.owner, req.repo, req.number);
    case "gh.submitReview":
      return gql.submitReview(
        { fetchImpl: boundFetch, token: await requireToken() },
        {
          pullRequestId: req.pullRequestId,
          commitOID: req.commitOID,
          event: req.event,
          body: req.body,
          threads: req.threads,
        },
      );
    case "gh.replyThread":
      return gql.replyThread({ fetchImpl: boundFetch, token: await requireToken() }, req.threadId, req.body);
    case "gh.setThreadResolved":
      return gql.setThreadResolved({ fetchImpl: boundFetch, token: await requireToken() }, req.threadId, req.resolved);
    case "ai.status": {
      const ai = await getAi();
      return aiStatus(ai, await providerGranted(ai));
    }
    case "ai.config.set": {
      const existing = (await getAi()) ?? { provider: req.provider, model: req.model, keys: {}, consented: false };
      const keys = { ...existing.keys };
      if (req.provider !== "ollama" && req.apiKey !== null) keys[req.provider] = req.apiKey;
      const consented = providerNeedsConsent(req.provider) ? req.consented === true : false;
      await setAi({ provider: req.provider, model: req.model, keys, consented });
      if (existing.provider !== req.provider) {
        await chrome.permissions.remove({ origins: [PROVIDER_ORIGIN[existing.provider]] }).catch(() => undefined);
      }
      const ai = await getAi();
      return aiStatus(ai, await providerGranted(ai));
    }
    case "ai.consent.set": {
      const ai = await getAi();
      if (!ai) return aiStatus(null, false);
      const consented = providerNeedsConsent(ai.provider) ? req.consented === true : false;
      await setAi({ ...ai, consented });
      const updated = await getAi();
      return aiStatus(updated, await providerGranted(updated));
    }
    case "ai.ask": {
      const origin = PROVIDER_ORIGIN[req.provider];
      const granted = await chrome.permissions.contains({ origins: [origin] });
      if (!granted) {
        const err: RpcError = { code: "PERMISSION_MISSING", message: `Grant access to ${origin} in the popup first` };
        throw err;
      }
      const ai = await getAi();
      if (!ai || ai.provider !== req.provider) {
        const err: RpcError = {
          code: "PERMISSION_MISSING",
          message: `Set ${origin} as the current Ask AI provider in the popup first`,
        };
        throw err;
      }
      if (providerNeedsConsent(req.provider) && ai.consented !== true) {
        const err: RpcError = {
          code: "PERMISSION_MISSING",
          message: `Consent to sending code to ${origin} in the popup first`,
        };
        throw err;
      }
      const apiKey = req.provider !== "ollama" ? (ai.keys[req.provider] ?? null) : null;
      const model = ai.model ?? "";
      const answer = await askAi(boundFetch, {
        provider: req.provider,
        model,
        apiKey,
        question: req.question,
        layer: req.layer,
        selection: req.selection,
      });
      return { answer };
    }
  }
}

export async function routeMessage(
  req: RpcRequest,
  sender: chrome.runtime.MessageSender,
): Promise<RpcResult<RpcRequest>> {
  const senderError = checkSender(sender, chrome.runtime.id, POPUP_ONLY_TYPES.has(req.type));
  if (senderError) return { ok: false, error: senderError };
  try {
    const data = await dispatch(req);
    return { ok: true, data } as RpcResult<RpcRequest>;
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && "message" in err) {
      return { ok: false, error: err as RpcError };
    }
    return { ok: false, error: toRpcError(err) };
  }
}

export function registerListeners(): void {
  chrome.runtime.onMessage.addListener((message: RpcEnvelope, sender, sendResponse) => {
    if (message?.ocs !== 1) return false;
    routeMessage(message.req, sender).then(sendResponse);
    return true;
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "ocs-device-flow") return;
    port.onMessage.addListener(() => {
      // keepalive ping while a device-flow is pending; no reply needed
    });
  });
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  registerListeners();
}
