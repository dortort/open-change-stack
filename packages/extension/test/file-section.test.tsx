import type { ParsedHunk } from "@open-changestack/schema";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileSection } from "../src/ui/diff/FileSection.tsx";
import type { DisplayFileGroup, DisplayHunk } from "../src/ui/model.ts";
import { type WorkspaceActions, WorkspaceTestProvider } from "../src/ui/workspace-context.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

function hunk(id: string, newStart: number): DisplayHunk {
  const parsed = {
    id,
    path: "src/x.ts",
    oldPath: null,
    coords: { path: "src/x.ts", oldStart: newStart, oldLines: 2, newStart, newLines: 2 },
    header: `@@ -${newStart},2 +${newStart},2 @@`,
    section: "",
    oldLine: newStart,
    newLine: newStart,
    diffPosition: 0,
    lines: [
      { kind: "context", content: "a", oldLine: newStart, newLine: newStart, position: 0, noNewlineAtEof: false },
      { kind: "add", content: "b", oldLine: null, newLine: newStart + 1, position: 1, noNewlineAtEof: false },
    ],
    additions: 1,
    deletions: 0,
    content: "",
    isGenerated: false,
    fileIndex: 0,
    hunkIndex: 0,
  } as unknown as ParsedHunk;
  return { hunkId: id, file: "src/x.ts", note: null, focusLines: null, hunk: parsed, stale: false };
}

function fileGroup(): DisplayFileGroup {
  return {
    path: "src/x.ts",
    oldPath: null,
    status: "modified",
    isBinary: false,
    hunks: [hunk("h1", 5), hunk("h2", 20)],
    additions: 2,
    deletions: 0,
  };
}

function render(opts: {
  viewed?: Set<string>;
  activeHunkId?: string | null;
  actions?: Partial<WorkspaceActions>;
}): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <WorkspaceTestProvider env={{ liveHeadSha: null }} actions={opts.actions ?? {}}>
        <FileSection
          index={0}
          file={fileGroup()}
          viewed={opts.viewed ?? new Set<string>()}
          activeHunkId={opts.activeHunkId ?? null}
          moves={[]}
          mode="unified"
          onToggleHunkViewed={() => {}}
          onCommentHunk={() => {}}
        />
      </WorkspaceTestProvider>,
    );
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

describe("FileSection", () => {
  it("marks every hunk in one write when Viewed is toggled", () => {
    const setHunksViewed = vi.fn();
    render({ actions: { setHunksViewed } });
    const box = container?.querySelector('[data-testid="ocs-file-viewed-0"]') as HTMLButtonElement;
    act(() => {
      box.click();
    });
    expect(setHunksViewed).toHaveBeenCalledTimes(1);
    expect(setHunksViewed).toHaveBeenCalledWith(["h1", "h2"], true);
  });

  it("derives the checked state from every hunk being viewed", () => {
    render({ viewed: new Set(["h1", "h2"]) });
    const box = container?.querySelector('[data-testid="ocs-file-viewed-0"]');
    expect(box?.getAttribute("data-state")).toBe("checked");
  });

  it("keeps a section holding the active hunk open even after collapse", () => {
    render({ activeHunkId: "h1" });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).not.toBeNull();
    const toggle = container?.querySelector('[data-testid="ocs-file-toggle-0"]') as HTMLButtonElement;
    act(() => {
      toggle.click();
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });
});
