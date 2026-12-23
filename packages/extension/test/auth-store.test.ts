import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configState, getConfig } from "../src/background/auth-store.ts";
import { CONFIG_KEY } from "../src/shared/storage-keys.ts";
import { clearChrome, type FakeChrome, installChrome } from "./helpers/chrome.ts";

let fake: FakeChrome;

beforeEach(() => {
  fake = installChrome();
  vi.stubEnv("VITE_GITHUB_CLIENT_ID", "build-default");
});

afterEach(() => {
  vi.unstubAllEnvs();
  clearChrome();
});

describe("getConfig client id fallback (contract 5.1)", () => {
  it("uses the build-time default when nothing is stored", async () => {
    expect((await getConfig()).clientId).toBe("build-default");
  });

  it("falls back to the build-time default when the stored override was cleared to null", async () => {
    await fake.storage.local.set({ [CONFIG_KEY]: { clientId: null, scope: "repo" } });
    expect((await getConfig()).clientId).toBe("build-default");
  });

  it("falls back to the build-time default when the stored override is an empty string", async () => {
    await fake.storage.local.set({ [CONFIG_KEY]: { clientId: "", scope: "repo" } });
    expect((await getConfig()).clientId).toBe("build-default");
  });

  it("uses a non-empty stored override", async () => {
    await fake.storage.local.set({ [CONFIG_KEY]: { clientId: "override-xyz", scope: "repo" } });
    expect((await getConfig()).clientId).toBe("override-xyz");
  });

  it("is null when the override is cleared and the build has no default", async () => {
    vi.stubEnv("VITE_GITHUB_CLIENT_ID", "");
    await fake.storage.local.set({ [CONFIG_KEY]: { clientId: null, scope: "repo" } });
    expect((await getConfig()).clientId).toBeNull();
  });
});

describe("configState hides the build-time default from the override field (contract 5.1)", () => {
  it("reports no override when only the build-time default is available", async () => {
    const state = configState(await getConfig());
    expect(state.clientId).toBeNull();
    expect(state.deviceFlowAvailable).toBe(true);
  });

  it("reports the stored override verbatim when one is set", async () => {
    await fake.storage.local.set({ [CONFIG_KEY]: { clientId: "override-xyz", scope: "repo" } });
    const state = configState(await getConfig());
    expect(state.clientId).toBe("override-xyz");
    expect(state.deviceFlowAvailable).toBe(true);
  });

  it("reports device flow unavailable when there is neither an override nor a default", async () => {
    vi.stubEnv("VITE_GITHUB_CLIENT_ID", "");
    const state = configState(await getConfig());
    expect(state.clientId).toBeNull();
    expect(state.deviceFlowAvailable).toBe(false);
  });
});
