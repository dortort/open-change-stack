import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn(async (_req: unknown) => ({
  ok: true,
  data: { scope: "repo", clientId: "cid", deviceFlowAvailable: true },
}));
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { WorkspaceHeader } from "../src/ui/WorkspaceHeader.tsx";

const auth: AuthStatus = { signedIn: true, login: "octocat", scopes: [], kind: "pat" };
const signedOut: AuthStatus = { signedIn: false, login: null, scopes: [], kind: null };

let root: Root | null = null;
let container: HTMLElement | null = null;

function render(element: React.JSX.Element): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(element);
  });
}

function buttonLabels(): string[] {
  return Array.from(container?.querySelectorAll("button") ?? []).map((b) => b.textContent ?? "");
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
});

describe("WorkspaceHeader Search/Focus controls (item 6)", () => {
  it("renders Search and Focus buttons when their handlers are provided", () => {
    render(
      createElement(WorkspaceHeader, {
        auth,
        focusMode: false,
        onSignedIn: vi.fn(),
        onToggleFocus: vi.fn(),
        onOpenSearch: vi.fn(),
        onExit: vi.fn(),
      }),
    );
    const labels = buttonLabels();
    expect(labels).toContain("Search");
    expect(labels).toContain("Focus mode");
    expect(labels).toContain("Close");
  });

  it("tells a signed-out reviewer about the popup token path (item 12 / contract 5.9)", () => {
    render(
      createElement(WorkspaceHeader, {
        auth: signedOut,
        focusMode: false,
        onSignedIn: vi.fn(),
        onToggleFocus: vi.fn(),
        onOpenSearch: vi.fn(),
        onExit: vi.fn(),
      }),
    );
    expect(container?.textContent ?? "").toContain("Open the extension popup to paste one.");
  });

  it("omits Search and Focus buttons when no handlers are provided (error-state header)", () => {
    render(
      createElement(WorkspaceHeader, {
        auth,
        onSignedIn: vi.fn(),
        onExit: vi.fn(),
      }),
    );
    const labels = buttonLabels();
    expect(labels).not.toContain("Search");
    expect(labels).not.toContain("Focus mode");
    expect(labels).not.toContain("Exit focus");
    expect(labels).toContain("Close");
  });
});
