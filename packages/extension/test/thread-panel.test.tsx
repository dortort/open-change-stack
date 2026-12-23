import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewThread } from "../src/shared/rpc.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { ThreadPanel } from "../src/ui/ThreadPanel.tsx";

const thread: ReviewThread = {
  id: "RT_kwThread1",
  isResolved: false,
  isOutdated: false,
  path: "src/limiter/store.ts",
  line: 72,
  startLine: null,
  diffSide: "RIGHT",
  startDiffSide: null,
  comments: [{ id: "c1", body: "existing comment", author: "octocat", createdAt: "2026-01-01T00:00:00Z", url: "u" }],
};

let root: Root | null = null;
let container: HTMLElement | null = null;
const onResolvedChange = vi.fn();
const onReplyPosted = vi.fn();

function render(resolved = false): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      createElement(ThreadPanel, { thread, resolved, viewerLogin: "octocat", onResolvedChange, onReplyPosted }),
    );
  });
}

function q<T extends HTMLElement>(testid: string): T | null {
  return container?.querySelector<T>(`[data-testid="${testid}"]`) ?? null;
}

function type(el: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  rpcMock.mockReset();
  onResolvedChange.mockReset();
  onReplyPosted.mockReset();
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

describe("ThreadPanel (item 4)", () => {
  it("sends a typed reply through gh.replyThread and shows it optimistically", async () => {
    rpcMock.mockResolvedValue({ ok: true, data: { commentId: "c2", url: "https://github.com/c2" } });
    render();
    const textarea = q<HTMLTextAreaElement>("ocs-thread-reply");
    expect(textarea).not.toBeNull();
    if (!textarea) return;
    type(textarea, "looks good to me");
    await click(q("ocs-thread-reply-submit") as HTMLElement);

    expect(rpcMock).toHaveBeenCalledWith({
      type: "gh.replyThread",
      threadId: "RT_kwThread1",
      body: "looks good to me",
    });
    const comments = container?.querySelectorAll('[data-testid="ocs-thread-comment"]');
    expect(comments?.length).toBe(2);
    expect(container?.textContent).toContain("looks good to me");
    expect(q<HTMLTextAreaElement>("ocs-thread-reply")?.value).toBe("");
    expect(onReplyPosted).toHaveBeenCalledWith(
      "RT_kwThread1",
      expect.objectContaining({ id: "c2", body: "looks good to me" }),
    );
  });

  it("resolves a thread through gh.setThreadResolved and reports it optimistically", async () => {
    rpcMock.mockResolvedValue({ ok: true, data: { threadId: "RT_kwThread1", isResolved: true } });
    render(false);
    const button = q("ocs-thread-resolve") as HTMLElement;
    expect(button.textContent).toBe("Resolve");
    await click(button);

    expect(rpcMock).toHaveBeenCalledWith({
      type: "gh.setThreadResolved",
      threadId: "RT_kwThread1",
      resolved: true,
    });
    expect(onResolvedChange).toHaveBeenNthCalledWith(1, "RT_kwThread1", true);
    expect(onResolvedChange).toHaveBeenLastCalledWith("RT_kwThread1", true);
  });

  it("unresolves a resolved thread", async () => {
    rpcMock.mockResolvedValue({ ok: true, data: { threadId: "RT_kwThread1", isResolved: false } });
    render(true);
    const button = q("ocs-thread-resolve") as HTMLElement;
    expect(button.textContent).toBe("Unresolve");
    await click(button);
    expect(rpcMock).toHaveBeenCalledWith({
      type: "gh.setThreadResolved",
      threadId: "RT_kwThread1",
      resolved: false,
    });
  });

  it("rolls back the optimistic reply and shows an error when the RPC fails", async () => {
    rpcMock.mockResolvedValue({ ok: false, error: { code: "GRAPHQL", message: "thread is locked" } });
    render();
    const textarea = q<HTMLTextAreaElement>("ocs-thread-reply");
    if (!textarea) throw new Error("no textarea");
    type(textarea, "a reply that will fail");
    await click(q("ocs-thread-reply-submit") as HTMLElement);

    const comments = container?.querySelectorAll('[data-testid="ocs-thread-comment"]');
    expect(comments?.length).toBe(1);
    expect(q("ocs-thread-error")?.textContent).toBe("thread is locked");
    expect(q<HTMLTextAreaElement>("ocs-thread-reply")?.value).toBe("a reply that will fail");
    expect(onReplyPosted).not.toHaveBeenCalled();
  });

  it("rolls back the optimistic resolve when the RPC fails", async () => {
    rpcMock.mockResolvedValue({ ok: false, error: { code: "GRAPHQL", message: "cannot resolve" } });
    render(false);
    await click(q("ocs-thread-resolve") as HTMLElement);
    expect(onResolvedChange).toHaveBeenNthCalledWith(1, "RT_kwThread1", true);
    expect(onResolvedChange).toHaveBeenLastCalledWith("RT_kwThread1", false);
    expect(q("ocs-thread-error")?.textContent).toBe("cannot resolve");
  });
});
