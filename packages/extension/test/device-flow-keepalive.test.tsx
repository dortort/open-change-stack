import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { SignIn } from "../src/ui/SignIn.tsx";

interface FakePort {
  name: string;
  postMessage: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

let ports: FakePort[] = [];
const connect = vi.fn((info: { name: string }) => {
  const port: FakePort = { name: info.name, postMessage: vi.fn(), disconnect: vi.fn() };
  ports.push(port);
  return port;
});

let flowState: { type: string } = { type: "idle" };

function installRpc(): void {
  rpcMock.mockImplementation(async (req: { type: string }) => {
    switch (req.type) {
      case "config.get":
        return { ok: true, data: { clientId: "cid", scope: "repo", deviceFlowAvailable: true } };
      case "auth.deviceFlow.state":
        return { ok: true, data: flowState };
      case "auth.deviceFlow.start":
        flowState = {
          type: "awaiting_user",
          status: "awaiting_user",
        } as unknown as { type: string };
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
  ports = [];
  connect.mockClear();
  flowState = { type: "idle" };
  rpcMock.mockReset();
  installRpc();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: "test-extension-id", connect },
  };
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(() => {
  vi.useRealTimers();
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
  (globalThis as unknown as { chrome: unknown }).chrome = undefined;
});

describe("Device Flow keep-alive port (contract 5.3 / item 5)", () => {
  it("opens the ocs-device-flow port and pings while the flow is pending", async () => {
    await mount();
    expect(connect).not.toHaveBeenCalled();

    const button = container?.querySelector("button");
    await act(async () => {
      button?.click();
    });

    expect(connect).toHaveBeenCalledWith({ name: "ocs-device-flow" });
    const port = ports[0];
    expect(port).toBeDefined();
    expect(port?.name).toBe("ocs-device-flow");
    expect(port?.postMessage).toHaveBeenCalledWith({ ping: 1 });

    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    expect((port?.postMessage.mock.calls.length ?? 0) >= 3).toBe(true);
  });

  it("disconnects the port when the flow ends (unmount)", async () => {
    await mount();
    const button = container?.querySelector("button");
    await act(async () => {
      button?.click();
    });
    const port = ports[0];
    expect(port?.disconnect).not.toHaveBeenCalled();

    await act(async () => {
      root?.unmount();
    });
    root = null;
    expect(port?.disconnect).toHaveBeenCalledTimes(1);
  });
});
