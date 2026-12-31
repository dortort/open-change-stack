import type { ParsedHunk, ParsedLine, SemanticMove } from "@open-changestack/schema";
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

function parsedHunk(lines: ParsedLine[], over: Partial<ParsedHunk> = {}): ParsedHunk {
  return {
    id: "h_test",
    path: "src/x.ts",
    oldPath: null,
    coords: { path: "src/x.ts", oldStart: 1, oldLines: lines.length, newStart: 1, newLines: lines.length },
    header: "@@ -1,3 +1,3 @@ x",
    section: "x",
    oldLine: 1,
    newLine: 1,
    diffPosition: 0,
    lines,
    additions: lines.filter((l) => l.kind === "add").length,
    deletions: lines.filter((l) => l.kind === "del").length,
    content: "",
    isGenerated: false,
    fileIndex: 0,
    hunkIndex: 0,
    ...over,
  } as unknown as ParsedHunk;
}

function displayHunk(hunk: ParsedHunk, over: Partial<DisplayHunk> = {}): DisplayHunk {
  return { hunkId: hunk.id, file: hunk.path, note: null, focusLines: null, hunk, stale: false, ...over };
}

function render(hunk: DisplayHunk, moves: SemanticMove[] = []): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      createElement(HunkView, {
        hunk,
        viewed: false,
        active: false,
        moves,
        mode: "unified",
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

describe("DiffRows (unified)", () => {
  it("shows separate old and new gutters per line kind", () => {
    const hunk = parsedHunk([
      line("context", "ctx", 5, 5, 0),
      line("add", "added", null, 6, 1),
      line("del", "removed", 6, null, 2),
    ]);
    render(displayHunk(hunk));
    const rows = container?.querySelectorAll(".ocs-urow") ?? [];
    expect(rows).toHaveLength(3);
    const nums = (row: Element): string[] =>
      Array.from(row.querySelectorAll(".ocs-unum")).map((n) => n.textContent ?? "");
    expect(nums(rows[0] as Element)).toEqual(["5", "5"]);
    expect(nums(rows[1] as Element)).toEqual(["", "6"]);
    expect(nums(rows[2] as Element)).toEqual(["6", ""]);
  });

  it("wraps long code through the ocs-ucode cell", () => {
    const hunk = parsedHunk([line("context", "x".repeat(400), 1, 1, 0)]);
    render(displayHunk(hunk));
    const code = container?.querySelector(".ocs-ucode");
    expect(code).not.toBeNull();
    expect(code?.textContent).toBe("x".repeat(400));
  });

  it("caps at 500 rows and reveals the rest on demand", () => {
    const lines = Array.from({ length: 600 }, (_, i) => line("context", `l${i}`, i + 1, i + 1, i));
    const hunk = parsedHunk(lines);
    render(displayHunk(hunk));
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(500);
    const more = container?.querySelector('[data-testid="ocs-hunk-more-h_test"]');
    expect(more?.textContent).toContain("Show 100 more lines");
    act(() => {
      (more as HTMLButtonElement).click();
    });
    expect(container?.querySelectorAll(".ocs-urow")).toHaveLength(600);
    expect(container?.querySelector('[data-testid="ocs-hunk-more-h_test"]')).toBeNull();
  });

  it("omits moved lines and keeps the others", () => {
    const hunk = parsedHunk([line("context", "keep", 5, 5, 0), line("add", "relocated-block", null, 7, 1)]);
    const move: SemanticMove = {
      id: "m1",
      from: { file: "src/other.ts", start_line: 1, end_line: 1 },
      to: { file: "src/x.ts", start_line: 7, end_line: 7 },
      similarity: 0.9,
      token_edits: 1,
      covered_hunk_ids: ["h_test"],
    } as unknown as SemanticMove;
    render(displayHunk(hunk), [move]);
    expect(container?.textContent).toContain("keep");
    expect(container?.textContent).not.toContain("relocated-block");
  });

  it("marks the focus line", () => {
    const hunk = parsedHunk([line("context", "a", 5, 5, 0), line("add", "b", null, 6, 1)]);
    render(displayHunk(hunk, { focusLines: [6] }));
    const rows = container?.querySelectorAll(".ocs-urow") ?? [];
    expect((rows[0] as Element).classList.contains("ocs-row-focus")).toBe(false);
    expect((rows[1] as Element).classList.contains("ocs-row-focus")).toBe(true);
  });
});
