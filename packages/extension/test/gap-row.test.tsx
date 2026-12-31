import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileGap } from "../src/shared/context-gaps.ts";
import { GapRow } from "../src/ui/diff/GapRow.tsx";
import type { DiffMode } from "../src/ui/diff/useDiffMode.ts";
import { type WorkspaceEnv, WorkspaceTestProvider } from "../src/ui/workspace-context.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

const HEAD_LINES = Array.from({ length: 20 }, (_, i) => `l${i + 1}`);

interface Opts {
  env?: Partial<WorkspaceEnv>;
  actions?: { openLayer?: (layerId: string, hunkId?: string | null) => void };
  mode?: DiffMode;
  lines?: string[] | null;
  failed?: boolean;
  onExpand?: () => void;
}

function tree(gap: FileGap, opts: Opts): React.JSX.Element {
  return (
    <WorkspaceTestProvider env={opts.env ?? { liveHeadSha: "sha" }} actions={opts.actions ?? {}}>
      <GapRow
        gap={gap}
        language={null}
        mode={opts.mode ?? "unified"}
        lines={opts.lines ?? null}
        failed={opts.failed ?? false}
        onExpand={opts.onExpand ?? (() => {})}
      />
    </WorkspaceTestProvider>
  );
}

function render(gap: FileGap, opts: Opts = {}): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(tree(gap, opts));
  });
}

function rerender(gap: FileGap, opts: Opts = {}): void {
  act(() => {
    root?.render(tree(gap, opts));
  });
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

function click(sel: string): void {
  const el = container?.querySelector(sel) as HTMLButtonElement | null;
  if (!el) throw new Error(`no element ${sel}`);
  act(() => {
    el.click();
  });
}

describe("GapRow", () => {
  it("links a cross-layer hunk segment and falls back when the layer is gone", () => {
    const gap: FileGap = { position: "before", anchorHunkId: "h1", segments: [{ kind: "hunk", hunkId: "h2" }] };
    const openLayer = vi.fn();
    render(gap, {
      env: { liveHeadSha: "sha", layerOfHunk: () => ({ id: "L2", order: 3, title: "T" }) },
      actions: { openLayer },
    });
    const btn = container?.querySelector("button");
    expect(btn?.textContent).toBe("Changed in layer 3");
    act(() => {
      (btn as HTMLButtonElement).click();
    });
    expect(openLayer).toHaveBeenCalledWith("L2", "h2");

    act(() => {
      root?.unmount();
    });
    root = null;
    render(gap, { env: { liveHeadSha: "sha", layerOfHunk: () => null } });
    expect(container?.querySelector("button")).toBeNull();
    expect(container?.textContent).toContain("Changed in another layer");
  });

  it("expands a small unchanged segment with both numbers and calls onExpand", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 6, oldStart: 1 }],
    };
    const onExpand = vi.fn();
    render(gap, { lines: HEAD_LINES, onExpand });
    const expand = Array.from(container?.querySelectorAll("button") ?? []).find((b) =>
      b.textContent?.includes("Expand 6 unchanged lines"),
    );
    expect(expand).toBeDefined();
    act(() => {
      (expand as HTMLButtonElement).click();
    });
    expect(onExpand).toHaveBeenCalledTimes(1);
    const rows = container?.querySelectorAll(".ocs-urow") ?? [];
    expect(rows).toHaveLength(6);
    const first = (rows[0] as Element).querySelectorAll(".ocs-unum");
    expect([first[0]?.textContent, first[1]?.textContent]).toEqual(["1", "1"]);
  });

  it("numbers old lines from the segment offset after an insertion", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 10, newEnd: 12, oldStart: 7 }],
    };
    render(gap, { lines: HEAD_LINES });
    click("button");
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

  it("renders revealed context as split rows in split mode", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 3, oldStart: 1 }],
    };
    render(gap, { lines: HEAD_LINES, mode: "split" });
    click("button");
    const rows = container?.querySelectorAll(".ocs-srow") ?? [];
    expect(rows).toHaveLength(3);
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(0);
    const sides = (rows[0] as Element).querySelectorAll(".ocs-sside");
    expect(sides).toHaveLength(2);
    expect(sides[0]?.querySelector(".ocs-snum")?.textContent).toBe("1");
    expect(sides[1]?.querySelector(".ocs-snum")?.textContent).toBe("1");
  });

  it("offers up/down/all on a large segment and hides an empty EOF gap once fetched", () => {
    const large: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 10, newEnd: 80, oldStart: 10 }],
    };
    render(large, { lines: Array.from({ length: 100 }, (_, i) => `l${i + 1}`) });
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
    render(eof, { lines: null });
    expect(container?.querySelector('[data-testid="ocs-gap-up"]')).not.toBeNull();
    expect(container?.querySelector('[data-testid="ocs-gap-down"]')).not.toBeNull();
    expect(container?.querySelector('[data-testid="ocs-gap-all"]')).not.toBeNull();

    act(() => {
      root?.unmount();
    });
    root = null;
    render(eof, { lines: HEAD_LINES });
    expect(container?.querySelector('[data-testid="ocs-gap-after-h1"]')).toBeNull();
  });

  it("orders revealed context as top rows, controls, then bottom rows", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 200, oldStart: 1 }],
    };
    render(gap, { lines: Array.from({ length: 200 }, (_, i) => `l${i + 1}`) });
    click('[data-testid="ocs-gap-down"]');
    click('[data-testid="ocs-gap-up"]');
    const seq = Array.from(container?.querySelectorAll(".ocs-urow, .ocs-gap-controls") ?? []).map((el) =>
      el.classList.contains("ocs-gap-controls") ? "controls" : (el.querySelectorAll(".ocs-unum")[1]?.textContent ?? ""),
    );
    expect(seq).toHaveLength(41);
    expect(seq[0]).toBe("1");
    expect(seq[19]).toBe("20");
    expect(seq[20]).toBe("controls");
    expect(seq[21]).toBe("181");
    expect(seq[40]).toBe("200");
  });

  it("puts the controls before the revealed bottom rows on an EOF gap", () => {
    const eof: FileGap = {
      position: "after",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: null, oldStart: 1 }],
    };
    render(eof, { lines: Array.from({ length: 200 }, (_, i) => `l${i + 1}`) });
    click('[data-testid="ocs-gap-up"]');
    const seq = Array.from(container?.querySelectorAll(".ocs-urow, .ocs-gap-controls") ?? []).map((el) =>
      el.classList.contains("ocs-gap-controls") ? "controls" : (el.querySelectorAll(".ocs-unum")[1]?.textContent ?? ""),
    );
    expect(seq[0]).toBe("controls");
    expect(seq[1]).toBe("181");
    expect(seq[20]).toBe("200");
    expect(seq).toHaveLength(21);
  });

  it("Expand up on a 200-line EOF gap reveals exactly the last 20 lines", () => {
    const eof: FileGap = {
      position: "after",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: null, oldStart: 1 }],
    };
    render(eof, { lines: Array.from({ length: 200 }, (_, i) => `l${i + 1}`) });
    click('[data-testid="ocs-gap-up"]');
    const nums = Array.from(container?.querySelectorAll(".ocs-urow") ?? []).map(
      (r) => r.querySelectorAll(".ocs-unum")[1]?.textContent,
    );
    expect(nums).toHaveLength(20);
    expect(nums[0]).toBe("181");
    expect(nums[19]).toBe("200");
  });

  it("Expand down on a large leading gap reveals the first 20 lines", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 200, oldStart: 1 }],
    };
    render(gap, { lines: Array.from({ length: 250 }, (_, i) => `l${i + 1}`) });
    click('[data-testid="ocs-gap-down"]');
    const nums = Array.from(container?.querySelectorAll(".ocs-urow") ?? []).map(
      (r) => r.querySelectorAll(".ocs-unum")[1]?.textContent,
    );
    expect(nums).toHaveLength(20);
    expect(nums[0]).toBe("1");
    expect(nums[19]).toBe("20");
  });

  it("shows a loading state until the fetched lines arrive", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 6, oldStart: 1 }],
    };
    const onExpand = vi.fn();
    render(gap, { lines: null, onExpand });
    click("button");
    expect(onExpand).toHaveBeenCalled();
    expect(container?.querySelector('[data-testid="ocs-gap-loading"]')).not.toBeNull();
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(0);

    rerender(gap, { lines: HEAD_LINES, onExpand });
    expect(container?.querySelector('[data-testid="ocs-gap-loading"]')).toBeNull();
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(6);
  });

  it("caps a huge Expand all and offers a continue control", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 5000, oldStart: 1 }],
    };
    render(gap, { lines: Array.from({ length: 5100 }, (_, i) => `l${i + 1}`) });
    click('[data-testid="ocs-gap-all"]');
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(500);
    const more = container?.querySelector('[data-testid="ocs-gap-more"]') as HTMLButtonElement;
    expect(more.textContent).toContain("Show 4500 more lines");
    act(() => {
      more.click();
    });
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(1000);
  });

  it("shows Context unavailable with no head sha and after a failed fetch", () => {
    const gap: FileGap = {
      position: "before",
      anchorHunkId: "h1",
      segments: [{ kind: "unchanged", newStart: 1, newEnd: 6, oldStart: 1 }],
    };
    render(gap, { env: { liveHeadSha: null } });
    expect(container?.querySelector('[data-testid="ocs-gap-error"]')?.textContent).toBe("Context unavailable");
    expect(Array.from(container?.querySelectorAll("button") ?? [])).toHaveLength(0);

    act(() => {
      root?.unmount();
    });
    root = null;
    render(gap, { env: { liveHeadSha: "sha" }, failed: true });
    expect(container?.querySelector('[data-testid="ocs-gap-error"]')?.textContent).toBe("Context unavailable");
  });
});
