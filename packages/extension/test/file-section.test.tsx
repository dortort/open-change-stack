import type { ParsedDiffFile, ParsedHunk } from "@open-changestack/schema";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileLinesResult } from "../src/content/file-contents.ts";
import { FileSection } from "../src/ui/diff/FileSection.tsx";
import type { DisplayFileGroup, DisplayHunk } from "../src/ui/model.ts";
import { type WorkspaceActions, type WorkspaceEnv, WorkspaceTestProvider } from "../src/ui/workspace-context.tsx";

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
  env?: Partial<WorkspaceEnv>;
  file?: DisplayFileGroup;
}): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <WorkspaceTestProvider env={{ liveHeadSha: null, ...opts.env }} actions={opts.actions ?? {}}>
        <FileSection
          index={0}
          file={opts.file ?? fileGroup()}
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

function coordHunk(
  id: string,
  c: { newStart: number; newLines: number; oldStart: number; oldLines: number },
): ParsedHunk {
  return {
    id,
    path: "src/x.ts",
    oldPath: null,
    coords: { path: "src/x.ts", ...c },
    header: "@@",
    section: "",
    oldLine: c.oldStart,
    newLine: c.newStart,
    diffPosition: 0,
    lines: [],
    additions: 0,
    deletions: 0,
    content: "",
    isGenerated: false,
    fileIndex: 0,
    hunkIndex: 0,
  } as unknown as ParsedHunk;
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

  it("builds gaps from the whole live file, not just the layer's hunks", async () => {
    const h2 = coordHunk("h2", { newStart: 20, newLines: 2, oldStart: 18, oldLines: 2 });
    const h1 = coordHunk("h1", { newStart: 5, newLines: 3, oldStart: 5, oldLines: 1 });
    const displayFile: DisplayFileGroup = {
      path: "src/x.ts",
      oldPath: null,
      status: "modified",
      isBinary: false,
      hunks: [{ hunkId: "h2", file: "src/x.ts", note: null, focusLines: null, hunk: h2, stale: false }],
      additions: 0,
      deletions: 0,
    };
    const fullFile = {
      path: "src/x.ts",
      oldPath: null,
      status: "modified",
      isBinary: false,
      hunks: [h1, h2],
      additions: 0,
      deletions: 0,
      oldMode: null,
      newMode: null,
      similarity: null,
      isLockfile: false,
      isGenerated: false,
      generatedReason: null,
    } as unknown as ParsedDiffFile;
    render({
      file: displayFile,
      env: {
        liveHeadSha: "sha",
        filesByPath: new Map([["src/x.ts", fullFile]]),
        layerOfHunk: (id) => (id === "h1" ? { id: "L1", order: 1, title: "T1" } : null),
        fetchFileLines: fetchOk(Array.from({ length: 30 }, (_, i) => `line${i + 1}`)),
      },
    });

    const gap = container?.querySelector('[data-testid="ocs-gap-before-h2"]') as HTMLElement;
    expect(gap).not.toBeNull();
    const changed = Array.from(gap.querySelectorAll("button")).find((b) => b.textContent === "Changed in layer 1");
    expect(changed).toBeDefined();

    // expand both unchanged segments; the insertion (new lines 5-7) is never offered as unchanged
    for (const label of ["Expand 4 unchanged lines", "Expand 12 unchanged lines"]) {
      const btn = Array.from(gap.querySelectorAll("button")).find((b) => b.textContent === label) as HTMLButtonElement;
      expect(btn).toBeDefined();
      await act(async () => {
        btn.click();
      });
    }
    const rows = Array.from(gap.querySelectorAll(".ocs-urow"));
    const nums = rows.map((r) => {
      const n = r.querySelectorAll(".ocs-unum");
      return [n[0]?.textContent, n[1]?.textContent];
    });
    // old numbers after the insertion are offset by +2; lines 5-7 never appear
    expect(nums).toContainEqual(["6", "8"]);
    expect(nums.map((p) => p[1])).not.toContain("5");
    expect(nums.map((p) => p[1])).not.toContain("6");
    expect(nums.map((p) => p[1])).not.toContain("7");
  });

  it("resets and refetches context on a head-sha change and ignores a late old result", async () => {
    let resolveOld: (r: FileLinesResult) => void = () => {};
    const fetchOld = vi.fn(() => new Promise<FileLinesResult>((r) => (resolveOld = r)));
    render({ env: { liveHeadSha: "sha1", fetchFileLines: fetchOld } });

    const gapSel = '[data-testid="ocs-gap-before-h1"]';
    const expandIn = (): HTMLButtonElement =>
      Array.from(container?.querySelectorAll(`${gapSel} button`) ?? []).find(
        (b) => b.textContent === "Expand 4 unchanged lines",
      ) as HTMLButtonElement;
    act(() => {
      expandIn().click();
    });
    expect(fetchOld).toHaveBeenCalledTimes(1);

    const fetchNew = vi.fn(async (): Promise<FileLinesResult> => ({ ok: true, lines: ["N1", "N2", "N3", "N4"] }));
    act(() => {
      root?.render(
        <WorkspaceTestProvider env={{ liveHeadSha: "sha2", fetchFileLines: fetchNew }}>
          <FileSection
            index={0}
            file={fileGroup()}
            viewed={new Set<string>()}
            activeHunkId={null}
            moves={[]}
            mode="unified"
            onToggleHunkViewed={() => {}}
            onCommentHunk={() => {}}
          />
        </WorkspaceTestProvider>,
      );
    });
    expect(container?.querySelectorAll(`${gapSel} .ocs-urow`)).toHaveLength(0);

    await act(async () => {
      expandIn().click();
    });
    expect(fetchNew).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveOld({ ok: true, lines: ["OLD1", "OLD2", "OLD3", "OLD4"] });
    });
    expect(container?.textContent).toContain("N1");
    expect(container?.textContent).not.toContain("OLD1");
  });

  it("disables the toggle on a forced-open section and keeps it open after the active hunk moves away", () => {
    render({ activeHunkId: "h1" });
    const toggle = container?.querySelector('[data-testid="ocs-file-toggle-0"]') as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    act(() => {
      toggle.click();
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).not.toBeNull();

    // move the active hunk off this file: it must stay expanded, not collapse from the rejected click
    act(() => {
      root?.render(
        <WorkspaceTestProvider env={{ liveHeadSha: null }}>
          <FileSection
            index={0}
            file={fileGroup()}
            viewed={new Set<string>()}
            activeHunkId={null}
            moves={[]}
            mode="unified"
            onToggleHunkViewed={() => {}}
            onCommentHunk={() => {}}
          />
        </WorkspaceTestProvider>,
      );
    });
    expect(container?.querySelector('[data-testid="ocs-hunk-h1"]')).not.toBeNull();
    const toggleAfter = container?.querySelector('[data-testid="ocs-file-toggle-0"]') as HTMLButtonElement;
    expect(toggleAfter.disabled).toBe(false);
  });
});
