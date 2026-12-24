import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider, AiStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { Popup } from "../src/popup/Popup.tsx";

let granted = false;
let statusProvider: AiProvider | null = "openai";
let consentedStored = false;

function enabledFor(provider: AiProvider | null, consent: boolean): boolean {
  if (!provider) return false;
  return granted && (provider === "ollama" || consent);
}

function installRpc(): void {
  rpcMock.mockImplementation(async (req: { type: string; provider?: AiProvider; consented?: boolean }) => {
    switch (req.type) {
      case "auth.status":
        return { ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } };
      case "config.get":
        return { ok: true, data: { clientId: "", scope: "repo", deviceFlowAvailable: true } };
      case "ai.status":
        return {
          ok: true,
          data: {
            provider: statusProvider,
            model: statusProvider ? "gpt-4" : null,
            enabled: enabledFor(statusProvider, consentedStored),
            hasKey: true,
            consented: statusProvider ? consentedStored : false,
          } satisfies AiStatus,
        };
      case "ai.config.set": {
        const provider = req.provider ?? "openai";
        const consent = provider === "ollama" ? false : req.consented === true;
        return {
          ok: true,
          data: {
            provider,
            model: "gpt-4",
            enabled: enabledFor(provider, consent),
            hasKey: true,
            consented: consent,
          } satisfies AiStatus,
        };
      }
      case "auth.deviceFlow.state":
        return { ok: true, data: { status: "idle" } };
      default:
        return { ok: true, data: {} };
    }
  });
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
  await act(async () => {
    await Promise.resolve();
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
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

async function clickConsent(): Promise<void> {
  const box = consentCheckbox();
  if (!box) throw new Error("no consent checkbox");
  await act(async () => {
    box.click();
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
  granted = false;
  statusProvider = "openai";
  consentedStored = false;
  rpcMock.mockReset();
  installRpc();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: "test-extension-id" },
    permissions: {
      contains: async (q: { origins?: string[] }) => (q.origins ?? []).every(() => granted),
      request: async () => granted,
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

describe("Popup Ask AI reflects granted permission plus consent (AA53)", () => {
  it("shows Enabled when the origin is granted and consent is stored", async () => {
    granted = true;
    consentedStored = true;
    await mount();
    expect(enableButtonText()).toBe("Enabled");
  });

  it("shows Enable when the origin is not granted, even with a consented stored provider", async () => {
    granted = false;
    consentedStored = true;
    await mount();
    expect(enableButtonText()).toBe("Enable");
  });

  it("shows Enable when no provider is stored, even if the origin is already granted", async () => {
    granted = true;
    statusProvider = null;
    await mount();
    expect(enableButtonText()).toBe("Enable");
  });

  it("disables Enable for a hosted provider until consent is ticked", async () => {
    granted = true;
    statusProvider = null;
    await mount();
    expect(enableButton().disabled).toBe(true);
    await clickConsent();
    expect(enableButton().disabled).toBe(false);
  });

  it("ends with Enabled after consent, Enable, then Save provider when no provider was stored", async () => {
    granted = true;
    statusProvider = null;
    await mount();
    expect(enableButtonText()).toBe("Enable");

    await clickConsent();
    await act(async () => {
      enableButton().click();
    });
    await settle();
    expect(enableButtonText()).toBe("Enable");

    await act(async () => {
      saveProviderButton().click();
    });
    await settle();
    expect(enableButtonText()).toBe("Enabled");
  });

  it("shows Enable after selecting a different, unsaved provider", async () => {
    granted = true;
    statusProvider = "openai";
    consentedStored = true;
    await mount();
    expect(enableButtonText()).toBe("Enabled");

    await selectAnthropic();
    expect(enableButtonText()).toBe("Enable");
  });

  it("clears the consent checkbox when the provider changes", async () => {
    granted = true;
    statusProvider = "openai";
    consentedStored = true;
    await mount();
    expect(consentChecked()).toBe(true);

    await selectAnthropic();
    expect(consentChecked()).toBe(false);
    expect(enableButton().disabled).toBe(true);
  });
});
