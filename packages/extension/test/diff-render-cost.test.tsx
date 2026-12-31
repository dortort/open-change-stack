import type { ParsedHunk } from "@open-changestack/schema";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CenterPane } from "../src/ui/CenterPane.tsx";
import { highlightToHtml } from "../src/ui/highlight.ts";
import type { DisplayFileGroup, DisplayHunk, DisplayLayer } from "../src/ui/model.ts";
import { WorkspaceTestProvider } from "../src/ui/workspace-context.tsx";
import { clearChrome, installChrome } from "./helpers/chrome.ts";

vi.mock("../src/ui/highlight.ts", async (orig) => {
  const actual = await orig<typeof import("../src/ui/highlight.ts")>();
  return { ...actual, highlightToHtml: vi.fn(actual.highlightToHtml) };
});

let root: Root | null = null;
let container: HTMLElement | null = null;
const originalMatchMedia = globalThis.matchMedia;

function hunk(id: string, path: string): DisplayHunk {
  const parsed = {
    id,
    path,
    oldPath: null,
    coords: { path, oldStart: 1, oldLines: 1, newStart: 1, newLines: 2 },
    header: "@@ -1 +1,2 @@",
    section: "",
    oldLine: 1,
    newLine: 1,
    diffPosition: 0,
    lines: [
      { kind: "context", content: `ctx ${id}`, oldLine: 1, newLine: 1, position: 0, noNewlineAtEof: false },
      { kind: "add", content: `add ${id}`, oldLine: null, newLine: 2, position: 1, noNewlineAtEof: false },
    ],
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

function layer(): DisplayLayer {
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
    files: [file(0), file(1), file(2)],
    hunks: [],
    stats: { files: 3, additions: 3, deletions: 0 },
    findings: [],
    moves: [],
  } as unknown as DisplayLayer;
}

function Harness(): React.JSX.Element {
  const [viewed, setViewed] = useState<ReadonlySet<string>>(new Set());
  return (
    <WorkspaceTestProvider env={{ liveHeadSha: null }}>
      <CenterPane
        containerRef={{ current: null }}
        layer={layer()}
        viewed={viewed}
        activeHunkId={null}
        routedHunkId={null}
        expandedMoves={new Set()}
        onToggleHunkViewed={(id) =>
          setViewed((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        onCommentHunk={() => {}}
        onToggleMove={() => {}}
        onNodeHunk={() => {}}
      />
    </WorkspaceTestProvider>
  );
}

beforeEach(() => {
  installChrome();
  (globalThis as { matchMedia?: unknown }).matchMedia = (q: string): MediaQueryList =>
    ({
      matches: false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;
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
  vi.mocked(highlightToHtml).mockClear();
  if (originalMatchMedia) (globalThis as { matchMedia?: unknown }).matchMedia = originalMatchMedia;
});

describe("diff render cost", () => {
  it("does not re-highlight rows when a hunk's viewed state toggles", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(<Harness />);
    });

    const spy = vi.mocked(highlightToHtml);
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    const before = spy.mock.calls.length;

    const box = container.querySelector('[data-testid="ocs-hunk-viewed-h0"]') as HTMLButtonElement;
    act(() => {
      box.click();
    });
    expect(container.querySelector('[data-testid="ocs-hunk-viewed-h0"]')?.getAttribute("data-state")).toBe("checked");
    expect(spy.mock.calls.length).toBe(before);
  });
});
