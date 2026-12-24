import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider, AiStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { Popup } from "../src/popup/Popup.tsx";

const ORIGIN: Record<AiProvider, string> = {
  openai: "https://api.openai.com/*",
  anthropic: "https://api.anthropic.com/*",
  gemini: "https://generativelanguage.googleapis.com/*",
  ollama: "http://localhost:11434/*",
};

// In-memory service worker: storage + granted origins, so the popup's displayed
// state is driven by the same rules as the real background.
let stored: { provider: AiProvider; model: string; keys: Record<string, string>; consented: boolean } | null = null;
let grantedOrigins: Set<string>;
let grantOnRequest = true;

function statusData(): AiStatus {
  if (!stored) return { provider: null, model: null, enabled: false, hasKey: false, consented: false };
  const needs = stored.provider !== "ollama";
  const hasKey = stored.provider === "ollama" || Boolean(stored.keys[stored.provider]);
  const consented = stored.consented === true;
  const grantedPerm = grantedOrigins.has(ORIGIN[stored.provider]);
  return {
    provider: stored.provider,
    model: stored.model,
    enabled: grantedPerm && (!needs || consented),
    hasKey,
    consented,
  };
}

function installRpc(): void {
  rpcMock.mockImplementation(
    async (req: {
      type: string;
      provider?: AiProvider;
      model?: string;
      apiKey?: string | null;
      consented?: boolean;
    }) => {
      switch (req.type) {
        case "auth.status":
          return { ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } };
        case "config.get":
          return { ok: true, data: { clientId: "", scope: "repo", deviceFlowAvailable: true } };
        case "ai.status":
          return { ok: true, data: statusData() };
        case "ai.config.set": {
          const provider = req.provider ?? "openai";
          const keys = { ...(stored?.keys ?? {}) };
          if (provider !== "ollama" && req.apiKey != null) keys[provider] = req.apiKey;
          const consented = provider !== "ollama" ? req.consented === true : false;
          stored = { provider, model: req.model || stored?.model || "", keys, consented };
          return { ok: true, data: statusData() };
        }
        case "auth.deviceFlow.state":
          return { ok: true, data: { status: "idle" } };
        default:
          return { ok: true, data: {} };
      }
    },
  );
}

let root: Root | null = null;
let container: HTMLElement | null = null;

async function mount(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(Popup));
  });
  await settle();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function enableButton(): HTMLButtonElement {
  const btn = container?.querySelector<HTMLButtonElement>('[data-testid="ocs-ai-enable"]');
  if (!btn) throw new Error("no enable button");
  return btn;
}

function enableButtonText(): string | undefined {
  return enableButton().textContent ?? undefined;
}

function saveProviderButton(): HTMLButtonElement {
  const btn = [...(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
    (b) => b.textContent === "Save provider",
  );
  if (!btn) throw new Error("no save provider button");
  return btn;
}

function consentCheckbox(): HTMLElement | null {
  return container?.querySelector<HTMLElement>('[data-testid="ocs-ai-consent"]') ?? null;
}

function consentChecked(): boolean {
  return consentCheckbox()?.getAttribute("data-state") === "checked";
}

function providerSelect(): HTMLSelectElement {
  const select = [...(container?.querySelectorAll<HTMLSelectElement>("select") ?? [])].find(
    (s) => s.querySelector('option[value="anthropic"]') !== null,
  );
  if (!select) throw new Error("no provider select");
  return select;
}

async function click(el: HTMLElement | null): Promise<void> {
  if (!el) throw new Error("no element to click");
  await act(async () => {
    el.click();
  });
  await settle();
}

async function selectAnthropic(): Promise<void> {
  const select = providerSelect();
  await act(async () => {
    select.value = "anthropic";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  stored = null;
  grantedOrigins = new Set<string>();
  grantOnRequest = true;
  rpcMock.mockReset();
  installRpc();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: "test-extension-id" },
    permissions: {
      contains: async (q: { origins?: string[] }) => (q.origins ?? []).every((o) => grantedOrigins.has(o)),
      request: async (q: { origins?: string[] }) => {
        if (!grantOnRequest) return false;
        for (const o of q.origins ?? []) grantedOrigins.add(o);
        return true;
      },
      remove: async (q: { origins?: string[] }) => {
        for (const o of q.origins ?? []) grantedOrigins.delete(o);
        return true;
      },
    },
    storage: {},
  };
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
  (globalThis as unknown as { chrome: unknown }).chrome = undefined;
});

describe("Popup Ask AI button reflects the service worker's stored status (AA53)", () => {
  it("shows Enabled when the origin is granted and consent is stored", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(enableButtonText()).toBe("Enabled");
  });

  it("shows Enable when the origin is not granted, even with consent stored", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    await mount();
    expect(enableButtonText()).toBe("Enable");
  });

  it("shows Enable when no provider is stored, even if the origin is already granted", async () => {
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(enableButtonText()).toBe("Enable");
  });

  it("disables Enable for a hosted provider until consent is ticked", async () => {
    await mount();
    expect(enableButton().disabled).toBe(true);
    await click(consentCheckbox());
    expect(enableButton().disabled).toBe(false);
  });

  it("Save unticked, then tick, then Enable ends Enabled and agrees with the stored status", async () => {
    await mount();
    await click(saveProviderButton());
    expect(enableButtonText()).toBe("Enable");
    expect(stored).toMatchObject({ provider: "openai", consented: false });

    await click(consentCheckbox());
    expect(stored).toMatchObject({ consented: true });
    expect(enableButtonText()).toBe("Enable"); // consent stored, but origin not granted yet

    await click(enableButton());
    expect(enableButtonText()).toBe("Enabled");
    expect(statusData().enabled).toBe(true);
  });

  it("unticking a stored consent withdraws it and makes Ask AI unavailable again", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(enableButtonText()).toBe("Enabled");

    await click(consentCheckbox());
    expect(consentChecked()).toBe(false);
    expect(stored).toMatchObject({ consented: false });
    expect(enableButtonText()).toBe("Enable");
    expect(statusData().enabled).toBe(false);
  });

  it("keeps showing Enable when the permission request is denied, even with consent ticked", async () => {
    grantOnRequest = false;
    await mount();
    await click(consentCheckbox());
    expect(stored).toMatchObject({ consented: true });
    await click(enableButton());
    expect(enableButtonText()).toBe("Enable");
    expect(statusData().enabled).toBe(false);
  });

  it("shows Enable and clears consent after selecting a different, unsaved provider", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(enableButtonText()).toBe("Enabled");
    expect(consentChecked()).toBe(true);

    await selectAnthropic();
    expect(enableButtonText()).toBe("Enable");
    expect(consentChecked()).toBe(false);
    expect(enableButton().disabled).toBe(true);
  });
});
