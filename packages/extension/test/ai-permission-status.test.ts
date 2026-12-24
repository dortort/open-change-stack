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
const OLLAMA_ORIGIN = "http://localhost:11434/*";

let fake: FakeChrome;

beforeEach(() => {
  vi.resetModules();
  fake = installChrome();
});

afterEach(() => {
  clearChrome();
  vi.restoreAllMocks();
});

describe("Ask AI enabled reflects the granted host permission and consent (AA53)", () => {
  it("a consented provider is enabled only once its origin is granted", async () => {
    await fake.storage.local.set({
      [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true },
    });
    const { routeMessage } = await import("../src/background/sw.ts");

    const before = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.data as AiStatus).toMatchObject({
      provider: "openai",
      hasKey: true,
      consented: true,
      enabled: false,
    });

    fake.permissions.granted.add(OPENAI_ORIGIN);
    const after = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect((after.data as AiStatus).enabled).toBe(true);
  });

  it("a stored config without consent reads as not enabled even when the origin is granted", async () => {
    fake.permissions.granted.add(OPENAI_ORIGIN);
    await fake.storage.local.set({
      [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: false },
    });
    const { routeMessage } = await import("../src/background/sw.ts");

    const status = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(status.ok).toBe(true);
    if (!status.ok) return;
    expect(status.data as AiStatus).toMatchObject({ consented: false, enabled: false });
  });

  it("a legacy stored config with no consent field reads as not consented and not enabled", async () => {
    fake.permissions.granted.add(OPENAI_ORIGIN);
    await fake.storage.local.set({ [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" } } });
    const { routeMessage } = await import("../src/background/sw.ts");

    const status = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(status.ok).toBe(true);
    if (!status.ok) return;
    expect(status.data as AiStatus).toMatchObject({ consented: false, enabled: false });
  });

  it("ollama needs the permission but no consent, and is enabled once granted", async () => {
    await fake.storage.local.set({
      [AI_KEY]: { provider: "ollama", model: "llama3.1", keys: {}, consented: false },
    });
    const { routeMessage } = await import("../src/background/sw.ts");

    const before = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect((before.data as AiStatus).enabled).toBe(false);

    fake.permissions.granted.add(OLLAMA_ORIGIN);
    const after = await routeMessage({ type: "ai.status" } as never, SENDER);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect((after.data as AiStatus).enabled).toBe(true);
  });

  it("ai.config.set stores consent and resets it when the provider changes", async () => {
    const { routeMessage } = await import("../src/background/sw.ts");

    const saved = await routeMessage(
      { type: "ai.config.set", provider: "openai", model: "gpt-4", apiKey: "sk-x", consented: true } as never,
      POPUP_SENDER,
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.data as AiStatus).toMatchObject({ provider: "openai", hasKey: true, consented: true, enabled: false });

    const switched = await routeMessage(
      { type: "ai.config.set", provider: "anthropic", model: "claude", apiKey: "sk-a", consented: false } as never,
      POPUP_SENDER,
    );
    expect(switched.ok).toBe(true);
    if (!switched.ok) return;
    expect(switched.data as AiStatus).toMatchObject({ provider: "anthropic", consented: false, enabled: false });
  });

  it("ai.config.set never records consent for ollama", async () => {
    const { routeMessage } = await import("../src/background/sw.ts");
    const saved = await routeMessage(
      { type: "ai.config.set", provider: "ollama", model: "llama3.1", apiKey: null, consented: true } as never,
      POPUP_SENDER,
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect((saved.data as AiStatus).consented).toBe(false);
  });

  it("ai.ask refuses a hosted provider that is granted but not consented", async () => {
    fake.permissions.granted.add(OPENAI_ORIGIN);
    await fake.storage.local.set({
      [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: false },
    });
    const { routeMessage } = await import("../src/background/sw.ts");

    const res = await routeMessage(
      {
        type: "ai.ask",
        provider: "openai",
        question: "why?",
        layer: { title: "t", rationale: "r" },
        selection: { path: "a.ts", side: "RIGHT", startLine: 1, endLine: 2, code: "x" },
      } as never,
      SENDER,
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("PERMISSION_MISSING");
  });

  it("ai.ask refuses a provider that is not the stored one, even if its origin stays granted", async () => {
    const ANTHROPIC_ORIGIN = "https://api.anthropic.com/*";
    fake.permissions.granted.add(OPENAI_ORIGIN);
    fake.permissions.granted.add(ANTHROPIC_ORIGIN);
    await fake.storage.local.set({
      [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-o", anthropic: "sk-a" }, consented: true },
    });
    const { routeMessage } = await import("../src/background/sw.ts");

    const res = await routeMessage(
      {
        type: "ai.ask",
        provider: "anthropic",
        question: "why?",
        layer: { title: "t", rationale: "r" },
        selection: { path: "a.ts", side: "RIGHT", startLine: 1, endLine: 2, code: "x" },
      } as never,
      SENDER,
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("PERMISSION_MISSING");
  });

  it("ai.config.set removes the previous provider's optional origin when the provider changes", async () => {
    const ANTHROPIC_ORIGIN = "https://api.anthropic.com/*";
    fake.permissions.granted.add(ANTHROPIC_ORIGIN);
    const { routeMessage } = await import("../src/background/sw.ts");

    await routeMessage(
      { type: "ai.config.set", provider: "anthropic", model: "claude", apiKey: "sk-a", consented: true } as never,
      POPUP_SENDER,
    );
    expect(fake.permissions.granted.has(ANTHROPIC_ORIGIN)).toBe(true);

    await routeMessage(
      { type: "ai.config.set", provider: "openai", model: "gpt-4", apiKey: "sk-o", consented: true } as never,
      POPUP_SENDER,
    );
    expect(fake.permissions.granted.has(ANTHROPIC_ORIGIN)).toBe(false);
  });

  it("ai.consent.set toggles consent on the stored config without touching provider or keys", async () => {
    await fake.storage.local.set({
      [AI_KEY]: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: false },
    });
    const { routeMessage } = await import("../src/background/sw.ts");

    await routeMessage({ type: "ai.consent.set", consented: true } as never, POPUP_SENDER);
    expect(
      fake.storage.local.store.get(AI_KEY) as { provider: string; keys: Record<string, string>; consented: boolean },
    ).toEqual({ provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true });

    await routeMessage({ type: "ai.consent.set", consented: false } as never, POPUP_SENDER);
    expect((fake.storage.local.store.get(AI_KEY) as { consented: boolean }).consented).toBe(false);
  });

  it("ai.consent.set is a no-op when no provider is stored", async () => {
    const { routeMessage } = await import("../src/background/sw.ts");
    const res = await routeMessage({ type: "ai.consent.set", consented: true } as never, POPUP_SENDER);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect((res.data as AiStatus).provider).toBeNull();
    expect(fake.storage.local.store.get(AI_KEY)).toBeUndefined();
  });
});
