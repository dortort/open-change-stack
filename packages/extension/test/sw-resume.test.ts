import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_FLOW_KEY } from "../src/shared/storage-keys.ts";
import { clearChrome, type FakeChrome, installChrome } from "./helpers/chrome.ts";

const SENDER = { id: "test-extension-id" } as chrome.runtime.MessageSender;

const SESSION = {
  state: {
    status: "awaiting_user",
    userCode: "ABCD-1234",
    verificationUri: "https://github.com/login/device",
    expiresAt: 9_999_999_999_999,
    intervalSec: 5,
  },
  deviceCode: null,
  clientId: "client-123",
  scope: "repo",
  expiresAt: 9_999_999_999_999,
  interval: 5,
};

let fake: FakeChrome;

beforeEach(() => {
  vi.resetModules();
  fake = installChrome();
});

afterEach(() => {
  clearChrome();
  vi.restoreAllMocks();
});

describe("service worker resumes a persisted Device Flow on the next RPC (contract 5.9)", () => {
  it("reads the persisted session when handling a non-deviceFlow RPC", async () => {
    await fake.storage.session.set({ [DEVICE_FLOW_KEY]: SESSION });
    const getSpy = vi.spyOn(fake.storage.session, "get");
    const { routeMessage } = await import("../src/background/sw.ts");

    const res = await routeMessage({ type: "auth.status" } as never, SENDER);

    expect(res.ok).toBe(true);
    expect(getSpy).toHaveBeenCalledWith(DEVICE_FLOW_KEY);
  });

  it("resumes only once across several RPCs", async () => {
    await fake.storage.session.set({ [DEVICE_FLOW_KEY]: SESSION });
    const getSpy = vi.spyOn(fake.storage.session, "get");
    const { routeMessage } = await import("../src/background/sw.ts");

    await routeMessage({ type: "auth.status" } as never, SENDER);
    await routeMessage({ type: "ai.status" } as never, SENDER);

    expect(getSpy.mock.calls.filter((c) => c[0] === DEVICE_FLOW_KEY)).toHaveLength(1);
  });
});
