import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../src/background/auth-store.ts";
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
