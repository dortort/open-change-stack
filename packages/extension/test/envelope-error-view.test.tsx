import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn(async (_req: unknown) => ({
  ok: true,
  data: { signedIn: true, login: "octocat", scopes: [], kind: "oauth" },
}));
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { EnvelopeErrorView } from "../src/ui/EnvelopeErrorView.tsx";

const signedIn: AuthStatus = { signedIn: true, login: "octocat", scopes: [], kind: "oauth" };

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

function retryButton(): HTMLButtonElement {
  const btn = container?.querySelector<HTMLButtonElement>('[data-testid="ocs-retry"]');
  if (!btn) throw new Error("no retry button");
  return btn;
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

describe("EnvelopeErrorView retry (finding 1)", () => {
  it("offers Retry to a signed-in reviewer, disables it in flight, and re-enables after a failure", async () => {
    let resolveRetry: (ok: boolean) => void = () => {};
    const onRetry = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveRetry = resolve;
        }),
    );
    render(createElement(EnvelopeErrorView, { message: "boom", initialAuth: signedIn, onRetry, onExit: vi.fn() }));

    expect(container?.textContent ?? "").toContain("Signed in as octocat");
    expect(retryButton().disabled).toBe(false);

    await act(async () => {
      retryButton().click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(retryButton().disabled).toBe(true);

    await act(async () => {
      retryButton().click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRetry(false);
      await Promise.resolve();
    });
    expect(retryButton().disabled).toBe(false);

    await act(async () => {
      retryButton().click();
    });
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
});
