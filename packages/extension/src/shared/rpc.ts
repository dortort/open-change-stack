import type { TransportEnvelope } from "@open-changestack/schema";

export type AiProvider = "openai" | "anthropic" | "gemini" | "ollama";

export const OLLAMA_URL = "http://localhost:11434";

export type AuthScope = "repo" | "public_repo";

export interface DraftThread {
  path: string;
  body: string;
  line: number;
  side: "LEFT" | "RIGHT";
  startLine?: number;
  startSide?: "LEFT" | "RIGHT";
}

export interface ReviewThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  startLine: number | null;
  diffSide: "LEFT" | "RIGHT";
  startDiffSide: "LEFT" | "RIGHT" | null;
  comments: Array<{ id: string; body: string; author: string | null; createdAt: string; url: string }>;
}

export type DeviceFlowState =
  | { status: "idle" }
  | { status: "requesting" }
  | { status: "awaiting_user"; userCode: string; verificationUri: string; expiresAt: number; intervalSec: number }
  | { status: "signed_in"; login: string }
  | {
      status: "error";
      code:
        | "expired_token"
        | "access_denied"
        | "device_flow_disabled"
        | "incorrect_client_credentials"
        | "network"
        | "no_client_id";
      message: string;
    };

export type RpcRequest =
  | { type: "auth.status" }
  | { type: "auth.deviceFlow.state" }
  | { type: "auth.deviceFlow.cancel" }
  | { type: "auth.deviceFlow.open" }
  | { type: "auth.deviceFlow.start"; scope: AuthScope }
  | { type: "auth.pat.set"; token: string }
  | { type: "auth.signOut" }
  | { type: "config.get" }
  | { type: "config.set"; clientId: string | null; scope: AuthScope }
  | { type: "gh.pull"; owner: string; repo: string; number: number }
  | { type: "gh.diff"; owner: string; repo: string; number: number }
  | { type: "gh.stickyEnvelope"; owner: string; repo: string; number: number }
  | { type: "gh.prState"; owner: string; repo: string; number: number }
  | { type: "gh.blob"; owner: string; repo: string; sha: string }
  | { type: "gh.fileContents"; owner: string; repo: string; path: string; ref: string }
  | {
      type: "gh.submitReview";
      pullRequestId: string;
      commitOID: string;
      event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
      body: string;
      threads: DraftThread[];
    }
  | { type: "gh.replyThread"; threadId: string; body: string }
  | { type: "gh.setThreadResolved"; threadId: string; resolved: boolean }
  | { type: "ai.status" }
  | { type: "ai.config.set"; provider: AiProvider; model: string; apiKey: string | null; consented: boolean }
  | { type: "ai.consent.set"; consented: boolean }
  | {
      type: "ai.ask";
      provider: AiProvider;
      question: string;
      layer: { title: string; rationale: string };
      selection: { path: string; side: "LEFT" | "RIGHT"; startLine: number; endLine: number; code: string };
    };

export type RpcType = RpcRequest["type"];

export interface AuthStatus {
  signedIn: boolean;
  login: string | null;
  scopes: string[];
  kind: "oauth" | "pat" | null;
}

export interface ConfigState {
  clientId: string | null;
  scope: AuthScope;
  deviceFlowAvailable: boolean;
}

export interface AiStatus {
  provider: AiProvider | null;
  model: string | null;
  enabled: boolean;
  hasKey: boolean;
  consented: boolean;
}

export function providerNeedsConsent(provider: AiProvider): boolean {
  return provider !== "ollama";
}

export interface RpcResponseMap {
  "auth.status": AuthStatus;
  "auth.deviceFlow.start": DeviceFlowState;
  "auth.deviceFlow.state": DeviceFlowState;
  "auth.deviceFlow.cancel": DeviceFlowState;
  "auth.deviceFlow.open": DeviceFlowState;
  "auth.pat.set": AuthStatus;
  "auth.signOut": AuthStatus;
  "config.get": ConfigState;
  "config.set": ConfigState;
  "gh.pull": { headSha: string; baseSha: string; nodeId: string };
  "gh.diff": { text: string };
  "gh.blob": { base64: string };
  "gh.fileContents": { text: string };
  "gh.stickyEnvelope": { envelope: TransportEnvelope | null };
  "gh.prState": { pullRequestId: string; headSha: string; threads: ReviewThread[] };
  "gh.submitReview": { id: string; state: string; url: string; submittedAt: string | null };
  "gh.replyThread": { commentId: string; url: string };
  "gh.setThreadResolved": { threadId: string; isResolved: boolean };
  "ai.status": AiStatus;
  "ai.config.set": AiStatus;
  "ai.consent.set": AiStatus;
  "ai.ask": { answer: string };
}

export type RpcErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN_SENDER"
  | "HTTP"
  | "GRAPHQL"
  | "NETWORK"
  | "PERMISSION_MISSING"
  | "BAD_REQUEST"
  | "INTERNAL";

export interface RpcError {
  code: RpcErrorCode;
  message: string;
}

export type RpcResult<T extends RpcRequest> =
  | { ok: true; data: RpcResponseMap[T["type"]] }
  | { ok: false; error: RpcError };

export interface RpcEnvelope {
  ocs: 1;
  req: RpcRequest;
}

export const POPUP_ONLY_TYPES: ReadonlySet<RpcType> = new Set<RpcType>([
  "auth.pat.set",
  "auth.signOut",
  "config.set",
  "ai.config.set",
  "ai.consent.set",
]);
