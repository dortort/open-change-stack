import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ParsedHunk } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRefIndex, type RefModel } from "../src/shared/ref-tokens.ts";
import { InlineText } from "../src/ui/InlineText.tsx";
import { RefIndexContext } from "../src/ui/ref-context.tsx";
import { type WorkspaceActions, WorkspaceActionsContext } from "../src/ui/workspace-context.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

const H_ID = "h_e3c6f286966c";

function makeIndex() {
  const model: RefModel = {
    layers: [
      {
        id: "layer-core",
        order: 2,
        title: "Core",
        isVirtual: false,
        hunks: [
          {
            hunkId: H_ID,
            file: "src/store.ts",
            hunk: {
              id: H_ID,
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
    layerOfHunk: (id) => (id === H_ID ? { id: "layer-core", order: 2, title: "Core" } : null),
  };
  return buildRefIndex(model);
}

function render(node: React.ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

const noopActions: WorkspaceActions = {
  openLayer: () => {},
  focusHunk: () => {},
  scrollToHunk: () => {},
  commentOnHunk: () => {},
  setHunksViewed: () => {},
};

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
});

describe("InlineText code spans", () => {
  it("renders a balanced span as a <code> element and the rest as plain text", () => {
    render(createElement(InlineText, { text: "set `license` field" }));
    const codes = container?.querySelectorAll("code") ?? [];
    expect(codes).toHaveLength(1);
    expect(codes[0]?.textContent).toBe("license");
    expect(container?.textContent).toBe("set license field");
  });

  it("renders text with no span without any <code>", () => {
    render(createElement(InlineText, { text: "plain path src/index.ts no spans" }));
    expect(container?.querySelectorAll("code")).toHaveLength(0);
    expect(container?.textContent).toBe("plain path src/index.ts no spans");
  });

  it("keeps HTML, mentions, links and schemes inert inside a span", () => {
    render(createElement(InlineText, { text: "a `<script>alert(1)</script> @user [x](javascript:alert) ://evil` b" }));
    expect(container?.querySelector("script")).toBeNull();
    expect(container?.querySelector("a")).toBeNull();
    const code = container?.querySelector("code");
    expect(code?.textContent).toBe("<script>alert(1)</script> @user [x](javascript:alert) ://evil");
    expect(container?.innerHTML).not.toContain("<script>");
  });

  it("renders HTML in the surrounding plain text as inert text too", () => {
    render(createElement(InlineText, { text: "before <img src=x onerror=alert(1)> after" }));
    expect(container?.querySelector("img")).toBeNull();
    expect(container?.textContent).toBe("before <img src=x onerror=alert(1)> after");
  });

  it("does not render an unbalanced or empty backtick as code", () => {
    render(createElement(InlineText, { text: "a `` b `unbalanced" }));
    expect(container?.querySelectorAll("code")).toHaveLength(0);
    expect(container?.textContent).toBe("a `` b `unbalanced");
  });
});

describe("InlineText reference links", () => {
  it("renders a ref as a button with data attributes and stops propagation on click", () => {
    const openLayer = vi.fn();
    const parent = vi.fn();
    render(
      createElement(
        "div",
        { onClick: parent },
        createElement(
          RefIndexContext.Provider,
          { value: makeIndex() },
          createElement(
            WorkspaceActionsContext.Provider,
            { value: { ...noopActions, openLayer } },
            createElement(InlineText, { text: "see src/store.ts lines 7-20 now" }),
          ),
        ),
      ),
    );
    const button = container?.querySelector<HTMLButtonElement>("button.ocs-ref");
    expect(button).not.toBeNull();
    expect(button?.getAttribute("data-ocs-ref-layer")).toBe("layer-core");
    expect(button?.getAttribute("data-ocs-ref-hunk")).toBe(H_ID);
    act(() => button?.click());
    expect(openLayer).toHaveBeenCalledWith("layer-core", H_ID);
    expect(parent).not.toHaveBeenCalled();
  });

  it("renders the label as plain text when links is false", () => {
    render(
      createElement(
        RefIndexContext.Provider,
        { value: makeIndex() },
        createElement(
          WorkspaceActionsContext.Provider,
          { value: noopActions },
          createElement(InlineText, { text: "see src/store.ts lines 7-20 now", links: false }),
        ),
      ),
    );
    expect(container?.querySelector("button.ocs-ref")).toBeNull();
    expect(container?.textContent).toBe("see src/store.ts lines 7-20 now");
  });

  it("renders plain text and does not throw without any providers", () => {
    expect(() => render(createElement(InlineText, { text: `code ${H_ID} here` }))).not.toThrow();
    expect(container?.querySelector("button.ocs-ref")).toBeNull();
    expect(container?.textContent).toBe(`code ${H_ID} here`);
  });

  it("never uses dangerouslySetInnerHTML", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(join(here, "..", "src", "ui", "InlineText.tsx"), "utf8");
    expect(source).not.toContain("dangerouslySetInnerHTML");
  });
});
