import type { AuthScope, DeviceFlowState } from "../shared/rpc.ts";
import type { StoredAuth } from "../shared/storage-keys.ts";

const DEVICE_CODE_URL = "https://github.com/login/device/code";
const ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";
const USER_URL = "https://api.github.com/user";
const GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";

export interface DeviceFlowSession {
  state: DeviceFlowState;
  deviceCode: string | null;
  clientId: string;
  scope: AuthScope;
  expiresAt: number;
  interval: number;
}

export interface DeviceFlowDeps {
  fetchImpl: typeof fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  persist: (snapshot: DeviceFlowSession | null) => Promise<void>;
  onSignedIn: (auth: StoredAuth) => Promise<void>;
  openUrl: (url: string) => Promise<void>;
}

function scopeString(scope: AuthScope): string {
  return scope === "repo" ? "repo read:user" : "public_repo read:user";
}

const ERROR_MESSAGES: Record<Extract<DeviceFlowState, { status: "error" }>["code"], string> = {
  expired_token: "The device code expired before you authorized it. Start again.",
  access_denied: "Authorization was denied.",
  device_flow_disabled: "Device Flow is not enabled on this OAuth App.",
  incorrect_client_credentials: "The configured client id is not valid for Device Flow.",
  network: "Could not reach GitHub. Check your connection and try again.",
  no_client_id: "No OAuth client id is configured. Set one in the extension popup or use a token.",
};

export class DeviceFlowController {
  private state: DeviceFlowState = { status: "idle" };
  private deviceCode: string | null = null;
  private clientId = "";
  private scope: AuthScope = "repo";
  private expiresAt = 0;
  private interval = 5;
  private verificationUri = "";
  private polling = false;
  private readonly deps: DeviceFlowDeps;

  constructor(deps: DeviceFlowDeps) {
    this.deps = deps;
  }

  getState(): DeviceFlowState {
    return this.state;
  }

  private snapshot(): DeviceFlowSession {
    return {
      state: this.state,
      deviceCode: this.deviceCode,
      clientId: this.clientId,
      scope: this.scope,
      expiresAt: this.expiresAt,
      interval: this.interval,
    };
  }

  private async setState(state: DeviceFlowState): Promise<void> {
    this.state = state;
    await this.deps.persist(this.snapshot());
  }

  private error(code: Extract<DeviceFlowState, { status: "error" }>["code"]): DeviceFlowState {
    return { status: "error", code, message: ERROR_MESSAGES[code] };
  }

  async start(scope: AuthScope, clientId: string | null): Promise<DeviceFlowState> {
    if (clientId === null || clientId.trim() === "") {
      await this.setState(this.error("no_client_id"));
      return this.state;
    }
    this.clientId = clientId.trim();
    this.scope = scope;
    this.deviceCode = null;
    await this.setState({ status: "requesting" });
    let body: Record<string, unknown>;
    try {
      const res = await this.deps.fetchImpl(DEVICE_CODE_URL, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: this.clientId, scope: scopeString(scope) }).toString(),
      });
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      await this.setState(this.error("network"));
      return this.state;
    }
    if (typeof body.error === "string") {
      await this.setState(this.error(this.mapError(body.error)));
      return this.state;
    }
    this.deviceCode = String(body.device_code);
    this.interval = typeof body.interval === "number" ? body.interval : 5;
    const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 900;
    this.expiresAt = this.deps.now() + expiresIn * 1000;
    this.verificationUri = String(body.verification_uri ?? "https://github.com/login/device");
    await this.setState({
      status: "awaiting_user",
      userCode: String(body.user_code),
      verificationUri: this.verificationUri,
      expiresAt: this.expiresAt,
      intervalSec: this.interval,
    });
    void this.poll();
    return this.state;
  }

  async open(): Promise<DeviceFlowState> {
    if (this.state.status === "awaiting_user") {
      await this.deps.openUrl(this.state.verificationUri);
    }
    return this.state;
  }

  async cancel(): Promise<DeviceFlowState> {
    this.polling = false;
    this.deviceCode = null;
    await this.setState({ status: "idle" });
    await this.deps.persist(null);
    return this.state;
  }

  resume(session: DeviceFlowSession): void {
    this.state = session.state;
    this.deviceCode = session.deviceCode;
    this.clientId = session.clientId;
    this.scope = session.scope;
    this.expiresAt = session.expiresAt;
    this.interval = session.interval;
    if (session.state.status === "awaiting_user") this.verificationUri = session.state.verificationUri;
    if (session.state.status === "awaiting_user" && session.deviceCode) {
      void this.poll();
    }
  }

  private mapError(error: string): Extract<DeviceFlowState, { status: "error" }>["code"] {
    switch (error) {
      case "access_denied":
        return "access_denied";
      case "expired_token":
        return "expired_token";
      case "device_flow_disabled":
        return "device_flow_disabled";
      case "incorrect_client_credentials":
      case "unsupported_grant_type":
        return "incorrect_client_credentials";
      default:
        return "network";
    }
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      while (this.polling && this.state.status === "awaiting_user" && this.deviceCode !== null) {
        if (this.deps.now() >= this.expiresAt) {
          await this.setState(this.error("expired_token"));
          return;
        }
        await this.deps.sleep(this.interval * 1000);
        if (!this.polling || this.state.status !== "awaiting_user") return;
        let body: Record<string, unknown>;
        try {
          const res = await this.deps.fetchImpl(ACCESS_TOKEN_URL, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: this.clientId,
              device_code: this.deviceCode,
              grant_type: GRANT_TYPE,
            }).toString(),
          });
          body = (await res.json()) as Record<string, unknown>;
        } catch {
          await this.setState(this.error("network"));
          return;
        }
        if (typeof body.access_token === "string") {
          await this.finishSignIn(body.access_token);
          return;
        }
        const error = typeof body.error === "string" ? body.error : "";
        if (error === "authorization_pending") continue;
        if (error === "slow_down") {
          const suggested = typeof body.interval === "number" ? body.interval : 0;
          this.interval = Math.max(this.interval + 5, suggested);
          await this.deps.persist(this.snapshot());
          continue;
        }
        await this.setState(this.error(this.mapError(error || "expired_token")));
        return;
      }
    } finally {
      this.polling = false;
    }
  }

  private async finishSignIn(accessToken: string): Promise<void> {
    let login = "";
    let avatarUrl = "";
    let scopes: string[] = [];
    try {
      const res = await this.deps.fetchImpl(USER_URL, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json" },
      });
      const scopeHeader = res.headers.get("x-oauth-scopes");
      scopes = scopeHeader ? scopeHeader.split(", ").filter((s) => s.length > 0) : [];
      const user = (await res.json()) as { login?: string; avatar_url?: string };
      login = String(user.login ?? "");
      avatarUrl = String(user.avatar_url ?? "");
    } catch {
      await this.setState(this.error("network"));
      return;
    }
    const auth: StoredAuth = {
      kind: "oauth",
      access_token: accessToken,
      login,
      avatar_url: avatarUrl,
      scopes,
      created_at: new Date(this.deps.now()).toISOString(),
    };
    await this.deps.onSignedIn(auth);
    this.polling = false;
    await this.deps.persist(null);
    this.state = { status: "signed_in", login };
  }
}
