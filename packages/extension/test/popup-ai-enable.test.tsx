import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider, AiStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { Popup } from "../src/popup/Popup.tsx";

let granted = false;
let statusProvider: AiProvider | null = "openai";
let configSetResult: AiStatus = { provider: "openai", model: "gpt-4", enabled: true, hasKey: true };

function installRpc(): void {
  rpcMock.mockImplementation(async (req: { type: string }) => {
    switch (req.type) {
      case "auth.status":
        return { ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } };
      case "config.get":
        return { ok: true, data: { clientId: "", scope: "repo", deviceFlowAvailable: true } };
      case "ai.status":
        return {
          ok: true,
          data: { provider: statusProvider, model: statusProvider ? "gpt-4" : null, enabled: granted, hasKey: true },
        };
      case "ai.config.set":
        return { ok: true, data: configSetResult };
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

function enableButtonText(): string | undefined {
  return container?.querySelector('[data-testid="ocs-ai-enable"]')?.textContent ?? undefined;
}

function enableButton(): HTMLButtonElement {
  const btn = container?.querySelector<HTMLButtonElement>('[data-testid="ocs-ai-enable"]');
  if (!btn) throw new Error("no enable button");
  return btn;
}

function saveProviderButton(): HTMLButtonElement {
  const btn = [...(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
    (b) => b.textContent === "Save provider",
  );
  if (!btn) throw new Error("no save provider button");
  return btn;
}

function providerSelect(): HTMLSelectElement {
  const select = [...(container?.querySelectorAll<HTMLSelectElement>("select") ?? [])].find(
    (s) => s.querySelector('option[value="anthropic"]') !== null,
  );
  if (!select) throw new Error("no provider select");
  return select;
}

beforeEach(() => {
  granted = false;
  statusProvider = "openai";
  configSetResult = { provider: "openai", model: "gpt-4", enabled: true, hasKey: true };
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

describe("Popup Ask AI button reflects the granted host permission (AA53)", () => {
  it("shows Enabled when the provider origin is already granted", async () => {
    granted = true;
    await mount();
    expect(enableButtonText()).toBe("Enabled");
  });

  it("shows Enable when the provider origin is not granted, even with a stored provider", async () => {
    granted = false;
    await mount();
    expect(enableButtonText()).toBe("Enable");
  });

  it("shows Enable when no provider is stored, even if the origin is already granted", async () => {
    granted = true;
    statusProvider = null;
    await mount();
    expect(enableButtonText()).toBe("Enable");
  });

  it("ends with Enabled after Enable then Save provider when no provider was stored", async () => {
    granted = true;
    statusProvider = null;
    configSetResult = { provider: "openai", model: "gpt-4", enabled: true, hasKey: true };
    await mount();
    expect(enableButtonText()).toBe("Enable");

    await act(async () => {
      enableButton().click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(enableButtonText()).toBe("Enable");

    await act(async () => {
      saveProviderButton().click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(enableButtonText()).toBe("Enabled");
  });

  it("shows Enable after selecting a different, unsaved provider", async () => {
    granted = true;
    statusProvider = "openai";
    await mount();
    expect(enableButtonText()).toBe("Enabled");

    const select = providerSelect();
    await act(async () => {
      select.value = "anthropic";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(enableButtonText()).toBe("Enable");
  });
});
