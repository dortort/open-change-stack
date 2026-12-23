import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { ErrorPanel } from "../src/ui/ErrorPanel.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

async function mount(signIn: boolean): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(ErrorPanel, {
        message: "Sign in to GitHub to load this diff.",
        signIn,
        onSignedIn: vi.fn(),
      }),
    );
  });
}

function hasSignIn(): boolean {
  return container?.querySelector('[data-testid="ocs-signin"]') !== null;
}

beforeEach(() => {
  rpcMock.mockReset();
  rpcMock.mockImplementation(async (req: { type: string }) => {
    if (req.type === "config.get")
      return { ok: true, data: { clientId: "cid", scope: "repo", deviceFlowAvailable: true } };
    if (req.type === "auth.deviceFlow.state") return { ok: true, data: { status: "idle" } };
    return { ok: true, data: {} };
  });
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

describe("ErrorPanel sign-in action (contract 5.5 step 4, AA51)", () => {
  it("offers the sign-in action whenever the diff load wants a sign-in, even with a stored token", async () => {
    await mount(true);
    expect(hasSignIn()).toBe(true);
  });

  it("shows no sign-in action when the error is not an auth failure", async () => {
    await mount(false);
    expect(hasSignIn()).toBe(false);
  });
});
