import type { ParsedHunk } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CenterPane } from "../src/ui/CenterPane.tsx";
import type { DisplayFileGroup, DisplayHunk, DisplayLayer } from "../src/ui/model.ts";
import { WorkspaceTestProvider } from "../src/ui/workspace-context.tsx";
import { clearChrome, installChrome } from "./helpers/chrome.ts";

let nodeTarget = "";
vi.mock("../src/ui/DiagramView.tsx", () => ({
  DiagramView: ({ onNodeHunk }: { onNodeHunk: (id: string) => void }) =>
    createElement(
      "button",
      { type: "button", "data-testid": "fake-node", onClick: () => onNodeHunk(nodeTarget) },
      "node",
    ),
}));

let root: Root | null = null;
let container: HTMLElement | null = null;
const originalMatchMedia = globalThis.matchMedia;

function setMatchMedia(matches: boolean): void {
  (globalThis as { matchMedia?: unknown }).matchMedia = (query: string): MediaQueryList =>
    ({ matches, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList;
}

function hunk(id: string, path: string): DisplayHunk {
  const parsed = {
    id,
    path,
    oldPath: null,
    coords: { path, oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 },
    header: "@@ -0,0 +1 @@",
    section: "",
    oldLine: 0,
    newLine: 1,
    diffPosition: 0,
    lines: [{ kind: "add", content: "x", oldLine: null, newLine: 1, position: 0, noNewlineAtEof: false }],
    additions: 1,
    deletions: 0,
    content: "",
    isGenerated: false,
    fileIndex: 0,
    hunkIndex: 0,
  } as unknown as ParsedHunk;
  return { hunkId: id, file: path, note: null, focusLines: null, hunk: parsed, stale: false };
}

function file(i: number): DisplayFileGroup {
  const path = `src/f${i}.ts`;
  return {
    path,
    oldPath: null,
    status: "added",
    isBinary: false,
    hunks: [hunk(`h${i}`, path)],
    additions: 1,
    deletions: 0,
  };
}

function layer(files: DisplayFileGroup[] | undefined): DisplayLayer {
  return {
    id: "L1",
    cohortId: "C1",
    order: 1,
    title: "A layer",
    rationale: "why",
    risk: "low",
    isGenerated: false,
    isVirtual: false,
    diagram: null,
    files,
    hunks: [],
    stats: { files: files?.length ?? 0, additions: 0, deletions: 0 },
    findings: [],
    moves: [],
  } as unknown as DisplayLayer;
}

function render(
  l: DisplayLayer,
  activeHunkId: string | null,
  onNodeHunk: (id: string) => void = () => {},
  routedHunkId: string | null = null,
): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <WorkspaceTestProvider env={{ liveHeadSha: null }}>
        <CenterPane
          containerRef={{ current: null }}
          layer={l}
          viewed={new Set<string>()}
          activeHunkId={activeHunkId}
          routedHunkId={routedHunkId}
          expandedMoves={new Set<string>()}
          onToggleHunkViewed={() => {}}
          onCommentHunk={() => {}}
          onToggleMove={() => {}}
          onNodeHunk={onNodeHunk}
        />
      </WorkspaceTestProvider>,
    );
  });
}

function diagramLayer(files: DisplayFileGroup[]): DisplayLayer {
  return { ...layer(files), diagram: { type: "flowchart", title: "d" } } as unknown as DisplayLayer;
}

function clickTestId(id: string): void {
  const el = container?.querySelector(`[data-testid="${id}"]`);
  if (!el) throw new Error(`no element ${id}`);
  (el as HTMLButtonElement).click();
}

beforeEach(() => {
  installChrome();
  setMatchMedia(false);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
  clearChrome();
  if (originalMatchMedia) (globalThis as { matchMedia?: unknown }).matchMedia = originalMatchMedia;
});

describe("CenterPane", () => {
  it("caps at 30 file sections with a show-more control", () => {
    render(layer(Array.from({ length: 35 }, (_, i) => file(i))), null);
    expect(container?.querySelectorAll(".ocs-file-section")).toHaveLength(30);
    const more = container?.querySelector('[data-testid="ocs-files-more"]');
    expect(more?.textContent).toContain("Show 5 more files");
  });

  it("extends the cap to include the active hunk's section", () => {
    render(layer(Array.from({ length: 35 }, (_, i) => file(i))), "h33");
    expect(container?.querySelector('[data-testid="ocs-file-33"]')).not.toBeNull();
    expect(container?.querySelector('[data-testid="ocs-file-34"]')).toBeNull();
  });

  it("renders no sections and does not throw when files is undefined", () => {
    expect(() => render(layer(undefined), null)).not.toThrow();
    expect(container?.querySelectorAll(".ocs-file-section")).toHaveLength(0);
    expect(container?.querySelector('[data-testid="ocs-center"]')).not.toBeNull();
  });

  it("renders a node target's section beyond the file cap and runs the scroll", () => {
    const onNodeHunk = vi.fn();
    nodeTarget = "h33";
    render(diagramLayer(Array.from({ length: 35 }, (_, i) => file(i))), null, onNodeHunk);
    expect(container?.querySelector('[data-testid="ocs-file-33"]')).toBeNull();
    act(() => {
      clickTestId("fake-node");
    });
    expect(onNodeHunk).toHaveBeenCalledWith("h33");
    expect(container?.querySelector('[data-testid="ocs-file-33"]')).not.toBeNull();
  });

  it("expands a collapsed section that holds the node target, even on a repeat click", () => {
    nodeTarget = "h1";
    render(diagramLayer([file(0), file(1), file(2)]), null);
    act(() => {
      clickTestId("ocs-file-toggle-1");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).toBeNull();
    act(() => {
      clickTestId("fake-node");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).not.toBeNull();

    act(() => {
      clickTestId("ocs-file-toggle-1");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).toBeNull();
    act(() => {
      clickTestId("fake-node");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).not.toBeNull();
  });

  it("forces open only the file holding the routed hunk and leaves the others collapsible", () => {
    render(layer([file(0), file(1), file(2)]), "h0", () => {}, "h1");
    const toggle0 = container?.querySelector('[data-testid="ocs-file-toggle-0"]') as HTMLButtonElement;
    const toggle1 = container?.querySelector('[data-testid="ocs-file-toggle-1"]') as HTMLButtonElement;
    expect(toggle1.disabled).toBe(true);
    expect(toggle0.disabled).toBe(false);
    act(() => {
      clickTestId("ocs-file-toggle-0");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h0"]')).toBeNull();
    act(() => {
      clickTestId("ocs-file-toggle-0");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h0"]')).not.toBeNull();
  });

  it("forces no file open and keeps the first file collapsible when no hunk is routed", () => {
    render(layer([file(0), file(1)]), "h0", () => {}, null);
    const toggle0 = container?.querySelector('[data-testid="ocs-file-toggle-0"]') as HTMLButtonElement;
    expect(toggle0.disabled).toBe(false);
    act(() => {
      clickTestId("ocs-file-toggle-0");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h0"]')).toBeNull();
    act(() => {
      clickTestId("ocs-file-toggle-0");
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h0"]')).not.toBeNull();
  });

  it("marks the default active hunk active and collapsible when no hunk is routed", () => {
    render(layer([file(0), file(1)]), "h0", () => {}, null);
    expect(container?.querySelector('[data-testid="ocs-hunk-h0"]')?.getAttribute("data-active")).toBe("1");
    const toggle0 = container?.querySelector('[data-testid="ocs-file-toggle-0"]') as HTMLButtonElement;
    expect(toggle0.disabled).toBe(false);
  });

  it("forces the routed hunk's file open and marks that hunk active", () => {
    render(layer([file(0), file(1)]), "h1", () => {}, "h1");
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')?.getAttribute("data-active")).toBe("1");
    const toggle1 = container?.querySelector('[data-testid="ocs-file-toggle-1"]') as HTMLButtonElement;
    expect(toggle1.disabled).toBe(true);
  });

  it("wraps the disabled Split button in a tooltip span when narrow", () => {
    setMatchMedia(true);
    render(layer([file(0)]), null);
    const wrap = container?.querySelector('[data-testid="ocs-split-tip-wrap"]');
    expect(wrap).not.toBeNull();
    expect(wrap?.querySelector('[data-testid="ocs-split-tip"]')?.textContent).toContain("wider window");
    const split = container?.querySelector('[data-testid="ocs-diff-mode-split"]') as HTMLButtonElement;
    expect(split.disabled).toBe(true);
  });
});
