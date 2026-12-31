import type { Finding, ParsedHunk } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type RefModel, resolveFindingTarget } from "../src/shared/ref-tokens.ts";
import { FindingsPanel } from "../src/ui/FindingsPanel.tsx";
import type { DisplayHunk, DisplayLayer } from "../src/ui/model.ts";

let root: Root | null = null;
let container: HTMLElement | null = null;

function liveHunk(id: string, path: string, newStart: number, newLines: number): DisplayHunk {
  return {
    hunkId: id,
    file: path,
    note: null,
    focusLines: null,
    stale: false,
    complexity: null,
    label: `${path} lines ${newStart}-${newStart + newLines - 1}`,
    hunk: {
      id,
      path,
      coords: { path, oldStart: newStart, oldLines: newLines, newStart, newLines },
    } as unknown as ParsedHunk,
  };
}

function layer(id: string, order: number, hunks: DisplayHunk[]): DisplayLayer {
  return {
    id,
    cohortId: "c",
    order,
    title: `Layer ${order}`,
    rationale: "r",
    risk: "low",
    isGenerated: false,
    isVirtual: false,
    diagram: null,
    files: [],
    hunks,
    stats: { files: 1, additions: 1, deletions: 0 },
    findings: [],
    moves: [],
  };
}

const FINDING: Finding = {
  id: "f1",
  severity: "major",
  category: "correctness",
  title: "A problem",
  explanation: "why",
  location: { file: "src/store.ts", start_line: 10, end_line: 10, side: "RIGHT" },
  layer_id: "layer-core",
} as unknown as Finding;

const LAYERS = [layer("layer-core", 2, [liveHunk("h_store", "src/store.ts", 7, 14)])];

const MODEL: RefModel = {
  layers: LAYERS,
  cohorts: [],
  findings: [],
  layerOfHunk: (id) => {
    for (const l of [...LAYERS].sort((a, b) => a.order - b.order)) {
      for (const h of l.hunks) if (h.hunkId === id) return { id: l.id, order: l.order, title: l.title };
    }
    return null;
  },
};
const targetFor = (f: Finding): { layerId: string; hunkId: string | null } => resolveFindingTarget(MODEL, f);

function render(node: React.ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(node));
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

describe("FindingsPanel", () => {
  it("shows the layer empty text", () => {
    render(
      createElement(FindingsPanel, {
        findings: [],
        scope: "layer",
        layers: LAYERS,
        selectedFindingId: null,
        onQueue: vi.fn(),
        onOpenLayer: vi.fn(),
        resolveTarget: targetFor,
      }),
    );
    expect(q("ocs-no-findings")?.textContent).toBe("No findings for this layer.");
  });

  it("shows the pull-request empty text", () => {
    render(
      createElement(FindingsPanel, {
        findings: [],
        scope: "pr",
        layers: LAYERS,
        selectedFindingId: null,
        onQueue: vi.fn(),
        onOpenLayer: vi.fn(),
        resolveTarget: targetFor,
      }),
    );
    expect(q("ocs-no-findings")?.textContent).toBe("No findings in this pull request.");
  });

  it("adds a Layer N button in pr scope that opens the finding's live hunk", () => {
    const onOpenLayer = vi.fn();
    render(
      createElement(FindingsPanel, {
        findings: [FINDING],
        scope: "pr",
        layers: LAYERS,
        selectedFindingId: null,
        onQueue: vi.fn(),
        onOpenLayer,
        resolveTarget: targetFor,
      }),
    );
    const layerBtn = q<HTMLButtonElement>("ocs-finding-layer-f1");
    expect(layerBtn?.textContent).toBe("Layer 2");
    act(() => layerBtn?.click());
    expect(onOpenLayer).toHaveBeenCalledWith("layer-core", "h_store");
  });

  it("has no Layer N button in layer scope and the location opens the hunk", () => {
    const onOpenLayer = vi.fn();
    render(
      createElement(FindingsPanel, {
        findings: [FINDING],
        scope: "layer",
        layers: LAYERS,
        selectedFindingId: null,
        onQueue: vi.fn(),
        onOpenLayer,
        resolveTarget: targetFor,
      }),
    );
    expect(q("ocs-finding-layer-f1")).toBeNull();
    act(() => q<HTMLButtonElement>("ocs-finding-loc-f1")?.click());
    expect(onOpenLayer).toHaveBeenCalledWith("layer-core", "h_store");
  });

  it("passes a null hunk id when no live hunk contains the location", () => {
    const onOpenLayer = vi.fn();
    const orphan = {
      ...FINDING,
      id: "f2",
      location: { ...FINDING.location, start_line: 999, end_line: 999 },
    } as Finding;
    render(
      createElement(FindingsPanel, {
        findings: [orphan],
        scope: "layer",
        layers: LAYERS,
        selectedFindingId: null,
        onQueue: vi.fn(),
        onOpenLayer,
        resolveTarget: targetFor,
      }),
    );
    act(() => q<HTMLButtonElement>("ocs-finding-loc-f2")?.click());
    expect(onOpenLayer).toHaveBeenCalledWith("layer-core", null);
  });
});
