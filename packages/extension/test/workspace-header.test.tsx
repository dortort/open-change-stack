import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn(async (_req: unknown) => ({
  ok: true,
  data: { scope: "repo", clientId: "cid", deviceFlowAvailable: true },
}));
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { PortalContainerContext } from "../src/ui/components/shadow-portal.tsx";
import { WorkspaceHeader } from "../src/ui/WorkspaceHeader.tsx";

const auth: AuthStatus = { signedIn: true, login: "octocat", scopes: [], kind: "pat" };
const signedOut: AuthStatus = { signedIn: false, login: null, scopes: [], kind: null };

let root: Root | null = null;
let container: HTMLElement | null = null;
let portal: HTMLElement | null = null;

// Mirror production: the popover renders into an explicit container, not the document.body fallback.
function render(element: React.JSX.Element): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  portal = document.createElement("div");
  container.appendChild(portal);
  root = createRoot(container);
  act(() => {
    root?.render(createElement(PortalContainerContext.Provider, { value: portal }, element));
  });
}

function buttonLabels(): string[] {
  return Array.from(container?.querySelectorAll("button") ?? []).map((b) => b.textContent ?? "");
}

function hasLabel(text: string): boolean {
  return buttonLabels().some((l) => l.includes(text));
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  portal = null;
  document.body.innerHTML = "";
});

describe("WorkspaceHeader Search/Focus controls (item 6)", () => {
  it("renders Search, Focus and a named Close control when the handlers are provided", () => {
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
    expect(hasLabel("Search")).toBe(true);
    expect(hasLabel("Focus")).toBe(true);
    expect(container?.querySelector('button[aria-label="Close workspace"]')).not.toBeNull();
  });

  it("tells a signed-out reviewer about the popup token path (item 12 / contract 5.9)", async () => {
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
    const trigger = container?.querySelector<HTMLButtonElement>('[data-testid="ocs-signin-open"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.click();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    // the popover content renders inside the provided portal container, not via the document.body fallback
    expect(portal?.textContent ?? "").toContain("Open the extension popup to paste one.");
  });

  it("omits Search and Focus buttons when no handlers are provided (error-state header)", () => {
    render(
      createElement(WorkspaceHeader, {
        auth,
        onSignedIn: vi.fn(),
        onExit: vi.fn(),
      }),
    );
    expect(hasLabel("Search")).toBe(false);
    expect(hasLabel("Focus")).toBe(false);
    expect(hasLabel("Exit focus")).toBe(false);
    expect(container?.querySelector('button[aria-label="Close workspace"]')).not.toBeNull();
  });
});

describe("WorkspaceHeader brand glyph", () => {
  it("leads the title with one decorative, single-colour glyph", () => {
    render(createElement(WorkspaceHeader, { auth, onSignedIn: vi.fn(), onExit: vi.fn() }));
    const marks = container?.querySelectorAll('[data-testid="ocs-brand-mark"]') ?? [];
    expect(marks).toHaveLength(1);
    const mark = marks[0];
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    expect(mark?.getAttribute("fill")).toBe("currentColor");
    expect(mark?.parentElement?.textContent).toBe("Change Stack");
    expect(mark?.parentElement?.firstElementChild).toBe(mark);
  });
});
