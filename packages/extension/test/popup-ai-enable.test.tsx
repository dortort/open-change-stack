import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { Popup } from "../src/popup/Popup.tsx";

let granted = false;

function installRpc(): void {
  rpcMock.mockImplementation(async (req: { type: string }) => {
    switch (req.type) {
      case "auth.status":
        return { ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } };
      case "config.get":
        return { ok: true, data: { clientId: "", scope: "repo", deviceFlowAvailable: true } };
      case "ai.status":
        return { ok: true, data: { provider: "openai", model: "gpt-4", enabled: granted, hasKey: true } };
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

beforeEach(() => {
  granted = false;
  rpcMock.mockReset();
  installRpc();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: "test-extension-id" },
    permissions: {
      contains: async (q: { origins?: string[] }) => (q.origins ?? []).every(() => granted),
      request: async () => true,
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
});
