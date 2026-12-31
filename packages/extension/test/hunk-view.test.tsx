import type { ParsedHunk, ParsedLine } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { HunkView } from "../src/ui/HunkView.tsx";
import type { DisplayHunk } from "../src/ui/model.ts";

let root: Root | null = null;
let container: HTMLElement | null = null;

function line(
  kind: ParsedLine["kind"],
  content: string,
  oldLine: number | null,
  newLine: number | null,
  position: number,
): ParsedLine {
  return { kind, content, oldLine, newLine, position, noNewlineAtEof: false };
}

function displayHunk(): DisplayHunk {
  const lines = [line("context", "a", 1, 1, 0), line("add", "b", null, 2, 1)];
  const hunk = {
    id: "h_test",
    path: "src/x.ts",
    oldPath: null,
    coords: { path: "src/x.ts", oldStart: 1, oldLines: 1, newStart: 1, newLines: 2 },
    header: "@@ -1 +1,2 @@ x",
    section: "x",
    oldLine: 1,
    newLine: 1,
    diffPosition: 0,
    lines,
    additions: 1,
    deletions: 0,
    content: "",
    isGenerated: false,
    fileIndex: 0,
    hunkIndex: 0,
  } as unknown as ParsedHunk;
  return { hunkId: hunk.id, file: hunk.path, note: "a `note`", focusLines: null, hunk, stale: false };
}

function render(mode: "unified" | "split"): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      createElement(HunkView, {
        hunk: displayHunk(),
        viewed: false,
        active: false,
        moves: [],
        mode,
        onToggleViewed: () => {},
        onComment: () => {},
      }),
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

describe("HunkView", () => {
  it("renders exactly one Comment control", () => {
    render("unified");
    const comments = Array.from(container?.querySelectorAll("button") ?? []).filter((b) => b.textContent === "Comment");
    expect(comments).toHaveLength(1);
  });

  it("has no inner scroll box or fixed max height", () => {
    render("unified");
    const hunk = container?.querySelector('[data-testid="ocs-hunk-h_test"]');
    expect(hunk).not.toBeNull();
    const offenders: string[] = [];
    for (const el of Array.from(hunk?.querySelectorAll<HTMLElement>("*") ?? [])) {
      const overflow = `${el.style.overflow} ${el.style.overflowX} ${el.style.overflowY}`;
      if (/\b(auto|scroll)\b/.test(overflow)) offenders.push(`overflow:${overflow.trim()}`);
      if (el.style.maxHeight !== "") offenders.push(`maxHeight:${el.style.maxHeight}`);
    }
    expect(offenders).toEqual([]);
  });

  it("renders without workspace providers in both modes", () => {
    expect(() => render("unified")).not.toThrow();
    expect(container?.querySelector('[data-testid="ocs-hunk-h_test"]')).not.toBeNull();
    act(() => {
      root?.unmount();
    });
    root = null;
    expect(() => render("split")).not.toThrow();
    expect(container?.querySelector(".ocs-srow")).not.toBeNull();
  });
});
