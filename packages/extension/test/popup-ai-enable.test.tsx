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

let stored: { provider: AiProvider; model: string; keys: Record<string, string>; consented: boolean } | null = null;
let grantedOrigins: Set<string>;
let grantOnRequest = true;
let removeCount = 0;
let events: string[] = [];
let deferStatus = false;
let statusQueue: Array<() => void> = [];

function resolveStatusAt(index: number): void {
  const fn = statusQueue.splice(index, 1)[0];
  if (fn) fn();
}

function resolveAllStatus(): void {
  while (statusQueue.length > 0) {
    const fn = statusQueue.shift();
    fn?.();
  }
}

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
      events.push(`rpc:${req.type}`);
      switch (req.type) {
        case "auth.status":
          return { ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } };
        case "config.get":
          return { ok: true, data: { clientId: "", scope: "repo", deviceFlowAvailable: true } };
        case "ai.status":
          if (deferStatus) {
            return new Promise((resolve) => {
              statusQueue.push(() => resolve({ ok: true, data: statusData() }));
            });
          }
          return { ok: true, data: statusData() };
        case "ai.config.set": {
          const provider = req.provider ?? "openai";
          const keys = { ...(stored?.keys ?? {}) };
          if (provider !== "ollama" && req.apiKey != null) keys[provider] = req.apiKey;
          const consented = provider !== "ollama" ? req.consented === true : false;
          stored = { provider, model: req.model || stored?.model || "", keys, consented };
          return { ok: true, data: statusData() };
        }
        case "ai.consent.set": {
          if (stored) stored = { ...stored, consented: stored.provider !== "ollama" ? req.consented === true : false };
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
  removeCount = 0;
  events = [];
  deferStatus = false;
  statusQueue = [];
  rpcMock.mockReset();
  installRpc();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: "test-extension-id" },
    permissions: {
      contains: async (q: { origins?: string[] }) => (q.origins ?? []).every((o) => grantedOrigins.has(o)),
      request: async (q: { origins?: string[] }) => {
        events.push("request");
        if (!grantOnRequest) return false;
        for (const o of q.origins ?? []) grantedOrigins.add(o);
        return true;
      },
      remove: async (q: { origins?: string[] }) => {
        removeCount += 1;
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

describe("Popup Ask AI button reflects the stored status (AA53)", () => {
  it("shows Enabled when the stored provider is granted and consented", async () => {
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

  it("keeps Enable disabled for an unsaved provider until it is saved", async () => {
    await mount();
    expect(enableButton().disabled).toBe(true);
    await click(consentCheckbox());
    expect(enableButton().disabled).toBe(true);
  });

  it("Save unticked, then tick, then Enable ends Enabled and agrees with stored status", async () => {
    await mount();
    await click(saveProviderButton());
    expect(stored).toMatchObject({ provider: "openai", consented: false });
    expect(enableButton().disabled).toBe(true);

    await click(consentCheckbox());
    expect(stored).toMatchObject({ consented: true });
    expect(enableButtonText()).toBe("Enable");
    expect(enableButton().disabled).toBe(false);

    await click(enableButton());
    expect(enableButtonText()).toBe("Enabled");
    expect(statusData().enabled).toBe(true);
  });

  it("requests the permission before any RPC in the Enable handler (user gesture)", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    await mount();
    events = [];
    await click(enableButton());
    expect(events[0]).toBe("request");
    expect(events.slice(0, events.indexOf("request")).some((e) => e.startsWith("rpc:"))).toBe(false);
  });

  it("ticking consent on the stored provider persists it; unticking withdraws it", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: false };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(enableButtonText()).toBe("Enable");

    await click(consentCheckbox());
    expect(stored).toMatchObject({ consented: true });
    expect(enableButtonText()).toBe("Enabled");

    await click(consentCheckbox());
    expect(stored).toMatchObject({ consented: false });
    expect(enableButtonText()).toBe("Enable");
    expect(statusData().enabled).toBe(false);
  });

  it("ticking consent for an unsaved provider does not touch stored config or remove an origin", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-o" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    await selectAnthropic();
    events = [];
    removeCount = 0;

    await click(consentCheckbox());
    expect(consentChecked()).toBe(true);
    expect(stored).toEqual({ provider: "openai", model: "gpt-4", keys: { openai: "sk-o" }, consented: true });
    expect(events.some((e) => e === "rpc:ai.config.set" || e === "rpc:ai.consent.set")).toBe(false);
    expect(removeCount).toBe(0);
    expect(enableButton().disabled).toBe(true);
  });

  it("keeps showing Enable when the permission request is denied", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantOnRequest = false;
    await mount();
    await click(enableButton());
    expect(enableButtonText()).toBe("Enable");
    expect(statusData().enabled).toBe(false);
  });

  it("clears the consent checkbox after selecting a different, unsaved provider", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(consentChecked()).toBe(true);

    await selectAnthropic();
    expect(consentChecked()).toBe(false);
    expect(enableButton().disabled).toBe(true);
  });

  it("Save after switching providers stores consent:false even while the status RPC is pending", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    await mount();
    expect(consentChecked()).toBe(true);

    deferStatus = true;
    await selectAnthropic();
    expect(consentChecked()).toBe(false);

    await click(saveProviderButton());
    const configSet = rpcMock.mock.calls
      .map((c) => c[0] as { type: string; consented?: boolean })
      .find((r) => r.type === "ai.config.set");
    expect(configSet?.consented).toBe(false);
    expect(stored).toMatchObject({ provider: "anthropic", consented: false });
    expect(consentChecked()).toBe(false);

    resolveAllStatus();
    await settle();
    expect(consentChecked()).toBe(false);
    expect(stored).toMatchObject({ provider: "anthropic", consented: false });
  });

  it("ignores a late status response for a provider that is no longer selected", async () => {
    stored = { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true };
    grantedOrigins.add(ORIGIN.openai);
    deferStatus = true;
    await mount();

    await selectAnthropic();
    // queue order: refresh (openai) then the anthropic selection; resolve anthropic first, openai late
    resolveStatusAt(1);
    await settle();
    resolveStatusAt(0);
    await settle();

    expect(providerSelect().value).toBe("anthropic");
    expect(consentChecked()).toBe(false);
    expect(enableButtonText()).toBe("Enable");
  });
});
