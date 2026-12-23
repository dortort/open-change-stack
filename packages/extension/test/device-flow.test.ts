import { describe, expect, it } from "vitest";
import { DeviceFlowController, type DeviceFlowDeps, type DeviceFlowSession } from "../src/background/device-flow.ts";
import type { StoredAuth } from "../src/shared/storage-keys.ts";

interface Handlers {
  deviceCode?: Record<string, unknown>;
  tokens?: Array<Record<string, unknown>>;
  user?: Record<string, unknown>;
  scopes?: string;
}

interface CapturedRequest {
  url: string;
  body: Record<string, string>;
}

function makeFetch(h: Handlers, requests: CapturedRequest[]): typeof fetch {
  let tokenIdx = 0;
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      const raw = typeof init.body === "string" ? init.body : "";
      requests.push({ url: u, body: Object.fromEntries(new URLSearchParams(raw)) });
    }
    let body: unknown = {};
    const headers = new Headers();
    if (u.includes("/login/device/code")) body = h.deviceCode;
    else if (u.includes("/login/oauth/access_token")) body = (h.tokens ?? [])[tokenIdx++] ?? {};
    else if (u.includes("/user")) {
      body = h.user;
      headers.set("x-oauth-scopes", h.scopes ?? "repo, read:user");
    }
    return { ok: true, headers, json: async () => body } as Response;
  }) as unknown as typeof fetch;
}

function makeController(
  h: Handlers,
  now = 1_000_000,
): {
  controller: DeviceFlowController;
  persisted: Array<DeviceFlowSession | null>;
  signedIn: StoredAuth[];
  opened: string[];
  requests: CapturedRequest[];
} {
  const persisted: Array<DeviceFlowSession | null> = [];
  const signedIn: StoredAuth[] = [];
  const opened: string[] = [];
  const requests: CapturedRequest[] = [];
  const deps: DeviceFlowDeps = {
    fetchImpl: makeFetch(h, requests),
    now: () => now,
    sleep: () => Promise.resolve(),
    persist: async (s) => {
      persisted.push(s);
    },
    onSignedIn: async (a) => {
      signedIn.push(a);
    },
    openUrl: async (url) => {
      opened.push(url);
    },
  };
  return { controller: new DeviceFlowController(deps), persisted, signedIn, opened, requests };
}

async function settle(controller: DeviceFlowController): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const status = controller.getState().status;
    if (status !== "awaiting_user" && status !== "requesting") break;
    await Promise.resolve();
  }
}

const DEVICE_CODE = {
  device_code: "dc",
  user_code: "ABCD-1234",
  verification_uri: "https://github.com/login/device",
  expires_in: 900,
  interval: 5,
};

describe("DeviceFlowController", () => {
  it("errors with no_client_id when no client id is configured", async () => {
    const { controller } = makeController({});
    const state = await controller.start("repo", null);
    expect(state).toEqual({ status: "error", code: "no_client_id", message: expect.any(String) });
  });

  it("reaches awaiting_user and then signs in on access_token", async () => {
    const h: Handlers = {
      deviceCode: DEVICE_CODE,
      tokens: [{ error: "authorization_pending" }, { access_token: "tok" }],
      user: { login: "octocat", avatar_url: "https://x/a.png" },
    };
    const { controller, signedIn, persisted } = makeController(h);
    const state = await controller.start("repo", "client-123");
    expect(state).toMatchObject({ status: "awaiting_user", userCode: "ABCD-1234" });
    await settle(controller);
    expect(controller.getState()).toEqual({ status: "signed_in", login: "octocat" });
    expect(signedIn[0]).toMatchObject({
      kind: "oauth",
      access_token: "tok",
      login: "octocat",
      scopes: ["repo", "read:user"],
    });
    expect(persisted.at(-1)).toBeNull();
  });

  it("opens the verification uri without changing state", async () => {
    const { controller, opened } = makeController({
      deviceCode: DEVICE_CODE,
      tokens: [{ error: "authorization_pending" }],
    });
    await controller.start("public_repo", "client-123");
    await controller.open();
    expect(opened).toEqual(["https://github.com/login/device"]);
  });

  it("takes the larger of interval+5 and the response interval on slow_down", async () => {
    // DEVICE_CODE.interval is 5; a response interval of 30 exceeds 5 + 5, so max() must pick 30.
    const h: Handlers = {
      deviceCode: DEVICE_CODE,
      tokens: [{ error: "slow_down", interval: 30 }, { access_token: "tok" }],
      user: { login: "octocat" },
    };
    const { controller, persisted } = makeController(h);
    await controller.start("repo", "client-123");
    await settle(controller);
    expect(persisted.some((s) => s?.interval === 30)).toBe(true);
    expect(persisted.some((s) => s?.interval === 10)).toBe(false);
  });

  it("adds 5 seconds on slow_down even when the response omits interval", async () => {
    const h: Handlers = {
      deviceCode: DEVICE_CODE,
      tokens: [{ error: "slow_down" }, { access_token: "tok" }],
      user: { login: "octocat" },
    };
    const { controller, persisted } = makeController(h);
    await controller.start("repo", "client-123");
    await settle(controller);
    expect(persisted.some((s) => s?.interval === 10)).toBe(true);
    expect(persisted.some((s) => s?.interval === 5 && s?.state.status === "awaiting_user")).toBe(true);
  });

  it("posts the documented form bodies and never a client secret", async () => {
    const h: Handlers = {
      deviceCode: DEVICE_CODE,
      tokens: [{ error: "authorization_pending" }, { access_token: "tok" }],
      user: { login: "octocat" },
    };
    const { controller, requests } = makeController(h);
    await controller.start("repo", "client-123");
    await settle(controller);

    const deviceReq = requests.find((r) => r.url.includes("/login/device/code"));
    expect(deviceReq?.body).toEqual({ client_id: "client-123", scope: "repo read:user" });
    expect(deviceReq && "client_secret" in deviceReq.body).toBe(false);

    const tokenReqs = requests.filter((r) => r.url.includes("/login/oauth/access_token"));
    expect(tokenReqs.length).toBeGreaterThan(0);
    for (const r of tokenReqs) {
      expect(r.body).toEqual({
        client_id: "client-123",
        device_code: "dc",
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      });
      expect("client_secret" in r.body).toBe(false);
    }
  });

  it("requests the public_repo scope string when asked", async () => {
    const { controller, requests } = makeController({
      deviceCode: DEVICE_CODE,
      tokens: [{ error: "authorization_pending" }],
    });
    await controller.start("public_repo", "client-123");
    const deviceReq = requests.find((r) => r.url.includes("/login/device/code"));
    expect(deviceReq?.body.scope).toBe("public_repo read:user");
  });

  it("maps a terminal error code", async () => {
    const { controller } = makeController({ deviceCode: DEVICE_CODE, tokens: [{ error: "access_denied" }] });
    await controller.start("repo", "client-123");
    await settle(controller);
    expect(controller.getState()).toMatchObject({ status: "error", code: "access_denied" });
  });

  it("does not run two concurrent poll loops after cancel and restart", async () => {
    const gates: Array<() => void> = [];
    let tokenPolls = 0;
    const deps: DeviceFlowDeps = {
      fetchImpl: (async (url: string | URL | Request) => {
        const u = String(url);
        const headers = new Headers();
        let body: unknown = {};
        if (u.includes("/login/device/code")) body = DEVICE_CODE;
        else if (u.includes("/login/oauth/access_token")) {
          tokenPolls++;
          body = { error: "authorization_pending" };
        } else if (u.includes("/user")) {
          body = { login: "octocat" };
          headers.set("x-oauth-scopes", "repo, read:user");
        }
        return { ok: true, headers, json: async () => body } as Response;
      }) as unknown as typeof fetch,
      now: () => 1_000_000,
      sleep: () => new Promise<void>((resolve) => gates.push(resolve)),
      persist: async () => {},
      onSignedIn: async () => {},
      openUrl: async () => {},
    };
    const controller = new DeviceFlowController(deps);
    const flush = async (): Promise<void> => {
      for (let i = 0; i < 30; i++) await Promise.resolve();
    };

    await controller.start("repo", "client-123"); // loop A parks at gates[0]
    await controller.cancel();
    await controller.start("repo", "client-123"); // loop B parks at gates[1]
    expect(gates).toHaveLength(2);

    gates[0]?.(); // wake the stale loop A: it must notice it is stale and not poll
    await flush();
    expect(tokenPolls).toBe(0);

    gates[1]?.(); // wake loop B: exactly one poll
    await flush();
    expect(tokenPolls).toBe(1);
  });

  it("expires when the device code lifetime elapses", async () => {
    const { controller } = makeController({
      deviceCode: { ...DEVICE_CODE, expires_in: 0 },
      tokens: [{ error: "authorization_pending" }],
    });
    await controller.start("repo", "client-123");
    await settle(controller);
    expect(controller.getState()).toMatchObject({ status: "error", code: "expired_token" });
  });
});
