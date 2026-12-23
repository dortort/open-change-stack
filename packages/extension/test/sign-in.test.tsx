import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { SignIn } from "../src/ui/SignIn.tsx";

let configScope: "repo" | "public_repo" = "repo";
let deviceFlowAvailable = true;

function installRpc(): void {
  rpcMock.mockImplementation(async (req: { type: string }) => {
    switch (req.type) {
      case "config.get":
        return { ok: true, data: { clientId: "cid", scope: configScope, deviceFlowAvailable } };
      case "auth.deviceFlow.state":
        return { ok: true, data: { status: "idle" } };
      case "auth.deviceFlow.start":
        return {
          ok: true,
          data: {
            status: "awaiting_user",
            userCode: "ABCD1234",
            verificationUri: "https://github.com/login/device",
            expiresAt: Date.now() + 900_000,
            intervalSec: 5,
          },
        };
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
    root?.render(createElement(SignIn, { onSignedIn: vi.fn() }));
  });
}

beforeEach(() => {
  configScope = "repo";
  deviceFlowAvailable = true;
  rpcMock.mockReset();
  installRpc();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
});

describe("SignIn re-reads config before starting Device Flow (contract 5.9 / item 3)", () => {
  it("uses the scope a popup set after the panel mounted, not the mount-time scope", async () => {
    await mount();

    configScope = "public_repo";
    const button = container?.querySelector("button");
    expect(button).not.toBeNull();
    await act(async () => {
      button?.click();
    });

    const startCall = rpcMock.mock.calls.find((c) => (c[0] as { type: string }).type === "auth.deviceFlow.start");
    expect(startCall).toBeDefined();
    expect((startCall?.[0] as { scope: string } | undefined)?.scope).toBe("public_repo");

    const configCalls = rpcMock.mock.calls.filter((c) => (c[0] as { type: string }).type === "config.get");
    expect(configCalls.length).toBeGreaterThanOrEqual(2);
  });

  it("enables the button when a config change arrives after mount (item 10)", async () => {
    deviceFlowAvailable = false;
    const listeners: Array<(changes: Record<string, unknown>, area: string) => void> = [];
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {},
      storage: {
        onChanged: {
          addListener: (l: (changes: Record<string, unknown>, area: string) => void) => listeners.push(l),
          removeListener: () => {},
        },
      },
    };

    await mount();
    const button = (): HTMLButtonElement | null | undefined => container?.querySelector("button");
    expect(button()?.disabled).toBe(true);

    deviceFlowAvailable = true;
    await act(async () => {
      for (const l of listeners) l({ config: { newValue: { clientId: "cid" } } }, "local");
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(button()?.disabled).toBe(false);

    (globalThis as unknown as { chrome: unknown }).chrome = undefined;
  });
});
