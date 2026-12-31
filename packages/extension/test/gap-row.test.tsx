import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileLinesResult } from "../src/content/file-contents.ts";
import type { FileGap } from "../src/shared/context-gaps.ts";
import { GapRow } from "../src/ui/diff/GapRow.tsx";
import { type WorkspaceEnv, WorkspaceTestProvider } from "../src/ui/workspace-context.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

async function render(
  gap: FileGap,
  env: Partial<WorkspaceEnv>,
  actions: { openLayer?: (layerId: string, hunkId?: string | null) => void } = {},
): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <WorkspaceTestProvider env={env} actions={actions}>
        <GapRow gap={gap} path="src/x.ts" language={null} />
      </WorkspaceTestProvider>,
    );
  });
}

function fetchOk(lines: string[]): WorkspaceEnv["fetchFileLines"] {
  return async (): Promise<FileLinesResult> => ({ ok: true, lines });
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

function click(sel: string): Promise<void> {
  const el = container?.querySelector(sel) as HTMLButtonElement | null;
  if (!el) throw new Error(`no element ${sel}`);
  return act(async () => {
    el.click();
  });
}

describe("GapRow", () => {
  it("links a cross-layer hunk segment and falls back when the layer is gone", async () => {
    const gap: FileGap = { position: "before", anchorHunkId: "h1", segments: [{ kind: "hunk", hunkId: "h2" }] };
    const openLayer = vi.fn();
    await render(gap, { liveHeadSha: "sha", layerOfHunk: () => ({ id: "L2", order: 3, title: "T" }) }, { openLayer });
    const btn = container?.querySelector("button");
    expect(btn?.textContent).toBe("Changed in layer 3");
    await act(async () => {
      (btn as HTMLButtonElement).click();
    });
    expect(openLayer).toHaveBeenCalledWith("L2", "h2");

    act(() => {
      root?.unmount();
    });
    root = null;
    await render(gap, { liveHeadSha: "sha", layerOfHunk: () => null });
    expect(container?.querySelector("button")).toBeNull();
    expect(container?.textContent).toContain("Changed in another layer");
  });

  it("expands a small unchanged segment with both line numbers", async () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 6, oldStart: 1 }],
    };
    await render(gap, {
      liveHeadSha: "sha",
      fetchFileLines: fetchOk(Array.from({ length: 20 }, (_, i) => `l${i + 1}`)),
    });
    const expand = Array.from(container?.querySelectorAll("button") ?? []).find((b) =>
      b.textContent?.includes("Expand 6 unchanged lines"),
    );
    expect(expand).toBeDefined();
    await act(async () => {
      (expand as HTMLButtonElement).click();
    });
    const rows = container?.querySelectorAll(".ocs-urow") ?? [];
    expect(rows).toHaveLength(6);
    const first = (rows[0] as Element).querySelectorAll(".ocs-unum");
    expect([first[0]?.textContent, first[1]?.textContent]).toEqual(["1", "1"]);
  });

  it("numbers old lines from the segment offset after an insertion", async () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 10, newEnd: 12, oldStart: 7 }],
    };
    await render(gap, {
      liveHeadSha: "sha",
      fetchFileLines: fetchOk(Array.from({ length: 20 }, (_, i) => `l${i + 1}`)),
    });
    await click("button");
    const rows = Array.from(container?.querySelectorAll(".ocs-urow") ?? []);
    const pairs = rows.map((r) => {
      const n = r.querySelectorAll(".ocs-unum");
      return [n[0]?.textContent, n[1]?.textContent];
    });
    expect(pairs).toEqual([
      ["7", "10"],
      ["8", "11"],
      ["9", "12"],
    ]);
  });

  it("offers up/down/all on a large segment and hides an empty EOF gap after fetch", async () => {
    const large: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 10, newEnd: 80, oldStart: 10 }],
    };
    await render(large, {
      liveHeadSha: "sha",
      fetchFileLines: fetchOk(Array.from({ length: 100 }, (_, i) => `l${i + 1}`)),
    });
    expect(container?.querySelector('[data-testid="ocs-gap-up"]')).not.toBeNull();
    expect(container?.querySelector('[data-testid="ocs-gap-down"]')).not.toBeNull();
    expect(container?.querySelector('[data-testid="ocs-gap-all"]')).not.toBeNull();

    act(() => {
      root?.unmount();
    });
    root = null;

    const eof: FileGap = {
      position: "after",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 21, newEnd: null, oldStart: 21 }],
    };
    await render(eof, {
      liveHeadSha: "sha",
      fetchFileLines: fetchOk(Array.from({ length: 20 }, (_, i) => `l${i + 1}`)),
    });
    expect(container?.querySelector('[data-testid="ocs-gap-up"]')).toBeNull();
    expect(container?.querySelector('[data-testid="ocs-gap-down"]')).not.toBeNull();
    await click('[data-testid="ocs-gap-all"]');
    expect(container?.querySelector('[data-testid="ocs-gap-after-h1"]')).toBeNull();
  });

  it("shows Context unavailable with no head sha and after a failed fetch", async () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 6, oldStart: 1 }],
    };
    await render(gap, { liveHeadSha: null });
    expect(container?.querySelector('[data-testid="ocs-gap-error"]')?.textContent).toBe("Context unavailable");
    expect(Array.from(container?.querySelectorAll("button") ?? [])).toHaveLength(0);

    act(() => {
      root?.unmount();
    });
    root = null;

    await render(gap, {
      liveHeadSha: "sha",
      fetchFileLines: async () => ({ ok: false, reason: "error" }),
    });
    await click("button");
    expect(container?.querySelector('[data-testid="ocs-gap-error"]')?.textContent).toBe("Context unavailable");
  });
});
