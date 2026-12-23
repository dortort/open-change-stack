import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiStatus } from "../src/shared/rpc.ts";
import { AI_KEY } from "../src/shared/storage-keys.ts";
import { clearChrome, type FakeChrome, installChrome } from "./helpers/chrome.ts";

const SENDER = { id: "test-extension-id" } as chrome.runtime.MessageSender;
const POPUP_SENDER = {
  id: "test-extension-id",
  url: "chrome-extension://test-extension-id/popup.html",
} as chrome.runtime.MessageSender;

const OPENAI_ORIGIN = "https://api.openai.com/*";

let fake: FakeChrome;

beforeEach(() => {
  vi.resetModules();
  fake = installChrome();
});

afterEach(() => {
  clearChrome();
  vi.restoreAllMocks();
});

describe("Ask AI enabled reflects the granted host permission (AA53)", () => {
  it("ai.status is enabled only when the stored provider's origin is granted", async () => {
    await fake.storage.local.set({ [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" } } });
    const { routeMessage } = await import("../src/background/sw.ts");

    const before = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.data as AiStatus).toMatchObject({ provider: "openai", hasKey: true, enabled: false });

    fake.permissions.granted.add(OPENAI_ORIGIN);
    const after = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect((after.data as AiStatus).enabled).toBe(true);
  });

  it("ai.config.set reports the provider as not enabled until the permission is granted", async () => {
    const { routeMessage } = await import("../src/background/sw.ts");

    const saved = await routeMessage(
      { type: "ai.config.set", provider: "openai", model: "gpt-4", apiKey: "sk-x" } as never,
      POPUP_SENDER,
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.data as AiStatus).toMatchObject({ provider: "openai", hasKey: true, enabled: false });
  });
});
