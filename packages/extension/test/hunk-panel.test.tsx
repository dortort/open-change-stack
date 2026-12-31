import type { HunkComplexity, ParsedHunk } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRefIndex, type RefModel } from "../src/shared/ref-tokens.ts";
import { HunkPanel } from "../src/ui/HunkPanel.tsx";
import type { DisplayHunk, DisplayLayer } from "../src/ui/model.ts";
import { RefIndexContext } from "../src/ui/ref-context.tsx";
import { type WorkspaceActions, WorkspaceActionsContext } from "../src/ui/workspace-context.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

function dh(id: string, complexity: HunkComplexity | null, note: string | null): DisplayHunk {
  return {
    hunkId: id,
    file: "src/store.ts",
    note,
    focusLines: null,
    stale: false,
    complexity,
    label: `src/store.ts (${id})`,
    hunk: {
      id,
      path: "src/store.ts",
      coords: { path: "src/store.ts", oldStart: 7, oldLines: 14, newStart: 7, newLines: 14 },
    } as unknown as ParsedHunk,
  };
}

function makeLayer(hunks: DisplayHunk[], isGenerated = false): DisplayLayer {
  return {
    id: "layer-core",
    cohortId: "c",
    order: 2,
    title: "Core",
    rationale: "r",
    risk: "low",
    isGenerated,
    isVirtual: false,
    diagram: null,
    files: [],
    hunks,
    stats: { files: 1, additions: 1, deletions: 0 },
    findings: [],
    moves: [],
  };
}

const index = buildRefIndex({
  layers: [
    {
      id: "other-layer",
      order: 5,
      title: "Other",
      isVirtual: false,
      hunks: [
        {
          hunkId: "h_other",
          file: "src/store.ts",
          hunk: {
            id: "h_other",
            path: "src/store.ts",
            coords: { path: "src/store.ts", oldStart: 7, oldLines: 14, newStart: 7, newLines: 14 },
          } as unknown as ParsedHunk,
        },
      ],
      moves: [],
      findings: [],
    },
  ],
  cohorts: [],
  findings: [],
  layerOfHunk: (id) => (id === "h_other" ? { id: "other-layer", order: 5, title: "Other" } : null),
} as RefModel);

const noop: WorkspaceActions = {
  openLayer: () => {},
  focusHunk: () => {},
  scrollToHunk: () => {},
  commentOnHunk: () => {},
  setHunksViewed: () => {},
};

function render(layer: DisplayLayer, actions: Partial<WorkspaceActions>, activeHunkId: string | null = null): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(
        RefIndexContext.Provider,
        { value: index },
        createElement(
          WorkspaceActionsContext.Provider,
          { value: { ...noop, ...actions } },
          createElement(HunkPanel, { layer, activeHunkId }),
        ),
      ),
    ),
  );
}

function q<T extends HTMLElement>(testid: string): T | null {
  return container?.querySelector<T>(`[data-testid="${testid}"]`) ?? null;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
});

describe("HunkPanel", () => {
  it("renders a complexity chip per hunk", () => {
    render(makeLayer([dh("h1", "high", null), dh("h2", "medium", null), dh("h3", "low", null)]), {});
    expect(q("ocs-hunk-complexity-h1")?.textContent).toBe("High");
    expect(q("ocs-hunk-complexity-h2")?.textContent).toBe("Medium");
    expect(q("ocs-hunk-complexity-h3")?.textContent).toBe("Low");
  });

  it("shows Not analyzed on a layer-generated layer and offers the Unrated filter", () => {
    render(makeLayer([dh("h1", null, null)], true), {});
    expect(q("ocs-hunk-complexity-h1")?.textContent).toBe("Not analyzed");
    expect(q("ocs-hunk-filter-unrated")).not.toBeNull();
  });

  it("filters cards by complexity", () => {
    render(makeLayer([dh("h1", "high", null), dh("h2", "low", null)]), {});
    act(() => q<HTMLButtonElement>("ocs-hunk-filter-low")?.click());
    expect(q("ocs-hunk-card-h1")).toBeNull();
    expect(q("ocs-hunk-card-h2")).not.toBeNull();
  });

  it("opens a hunk via focusHunk and comments via commentOnHunk", () => {
    const focusHunk = vi.fn();
    const commentOnHunk = vi.fn();
    render(makeLayer([dh("h1", "high", null)]), { focusHunk, commentOnHunk });
    act(() => q<HTMLButtonElement>("ocs-hunk-card-open-h1")?.click());
    expect(focusHunk).toHaveBeenCalledWith("h1");
    act(() => q<HTMLButtonElement>("ocs-hunk-card-comment-h1")?.click());
    expect(commentOnHunk).toHaveBeenCalledWith("h1");
  });

  it("a reference inside the note opens its layer and does not focus the card hunk", () => {
    const focusHunk = vi.fn();
    const openLayer = vi.fn();
    render(makeLayer([dh("h1", "high", "touches src/store.ts lines 7-20 nearby")]), { focusHunk, openLayer });
    const refBtn = container?.querySelector<HTMLButtonElement>('[data-testid="ocs-hunk-card-h1"] button.ocs-ref');
    expect(refBtn).not.toBeNull();
    act(() => refBtn?.click());
    expect(openLayer).toHaveBeenCalledWith("other-layer", "h_other");
    expect(focusHunk).not.toHaveBeenCalled();
  });

  it("renders the full note with no clamp class", () => {
    const note = "n".repeat(280);
    render(makeLayer([dh("h1", "high", note)]), {});
    const noteEl = container?.querySelector<HTMLElement>('[data-testid="ocs-hunk-card-h1"] .ocs-hunk-card-note');
    expect(noteEl).not.toBeNull();
    expect(noteEl?.textContent).toBe(note);
    expect(noteEl?.className).not.toContain("ocs-clamp-4");
  });

  it("nests no interactive element inside another", () => {
    render(makeLayer([dh("h1", "high", "touches src/store.ts lines 7-20 nearby")]), {});
    for (const btn of container?.querySelectorAll("button") ?? []) {
      expect(btn.querySelector("button, a, input, select, textarea")).toBeNull();
    }
  });
});
