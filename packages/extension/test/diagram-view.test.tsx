// @vitest-environment jsdom
import type { Diagram } from "@open-changestack/schema";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renderMock = vi.fn(async (_id: string, _text: string) => ({
  svg: '<svg id="ocs-test-svg" viewBox="0 0 200 100"><g class="node" id="flowchart-A-0"><rect></rect></g><marker id="ocs-arrow"></marker></svg>',
}));
vi.mock("mermaid", () => ({
  default: { initialize: vi.fn(), render: (id: string, text: string) => renderMock(id, text) },
}));

import { EscapeLayerProvider, useCloseTopEscapeLayer } from "../src/ui/components/escape-layer.tsx";
import { DiagramView, fitZoomFor } from "../src/ui/DiagramView.tsx";

const DIAGRAM: Diagram = {
  type: "flowchart",
  title: "Request admission",
  mermaid: "flowchart TD\n  A[Start] --> B[End]",
  node_links: {},
};

let root: Root | null = null;
let container: HTMLElement | null = null;
let closeTop: (() => boolean) | null = null;

function Harness({ diagram }: { diagram: Diagram }): React.JSX.Element {
  const closeRef = useRef(useCloseTopEscapeLayer());
  closeTop = closeRef.current;
  return createElement(DiagramView, { diagram, onNodeHunk: () => {} });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    if (container?.querySelector('[data-testid="ocs-diagram-title"]')) return;
  }
}

async function mount(diagram: Diagram = DIAGRAM): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(EscapeLayerProvider, null, createElement(Harness, { diagram })));
  });
  await settle();
}

function q<T extends HTMLElement>(testid: string): T | null {
  return container?.querySelector<T>(`[data-testid="${testid}"]`) ?? null;
}

function click(testid: string): void {
  q(testid)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

beforeEach(() => {
  renderMock.mockClear();
  closeTop = null;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("fitZoomFor", () => {
  it("clamps a tiny fit value up to the 0.25x minimum", () => {
    expect(fitZoomFor(320, 2000)).toBe(0.25);
  });
  it("caps the fit value at 1x for a small diagram", () => {
    expect(fitZoomFor(1000, 200)).toBe(1);
  });
  it("returns 1 when the viewport width is unknown", () => {
    expect(fitZoomFor(0, 2000)).toBe(1);
  });
});

describe("DiagramView", () => {
  it("renders the title and the full toolbar", async () => {
    await mount();
    expect(q("ocs-diagram-title")?.textContent).toBe("Request admission");
    expect(q("ocs-diagram-zoom-in")).not.toBeNull();
    expect(q("ocs-diagram-zoom-out")).not.toBeNull();
    expect(q("ocs-diagram-fit")).not.toBeNull();
    expect(q("ocs-diagram-fullscreen")).not.toBeNull();
    expect(q("ocs-diagram-collapse")).not.toBeNull();
  });

  it("steps zoom by 1.25 and restores it on fit", async () => {
    await mount();
    const canvas = container?.querySelector<HTMLElement>(".ocs-diagram-canvas");
    expect(canvas?.style.transform).toBe("scale(1)");
    await act(async () => {
      click("ocs-diagram-zoom-in");
    });
    expect(canvas?.style.transform).toBe("scale(1.25)");
    await act(async () => {
      click("ocs-diagram-zoom-in");
    });
    expect(canvas?.style.transform).toBe("scale(1.5625)");
    await act(async () => {
      click("ocs-diagram-fit");
    });
    expect(canvas?.style.transform).toBe("scale(1)");
  });

  it("toggles aria-expanded on collapse", async () => {
    await mount();
    const btn = q("ocs-diagram-collapse");
    expect(btn?.getAttribute("aria-expanded")).toBe("true");
    await act(async () => {
      click("ocs-diagram-collapse");
    });
    expect(btn?.getAttribute("aria-expanded")).toBe("false");
  });

  it("moves the one SVG node into the overlay and back without duplicating ids", async () => {
    await mount();
    expect(document.querySelectorAll("#ocs-test-svg").length).toBe(1);
    await act(async () => {
      click("ocs-diagram-fullscreen");
    });
    const overlay = q("ocs-diagram-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector("#ocs-test-svg")).not.toBeNull();
    expect(document.querySelectorAll("#ocs-test-svg").length).toBe(1);
    expect(renderMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      click("ocs-diagram-close");
    });
    expect(q("ocs-diagram-overlay")).toBeNull();
    expect(document.querySelectorAll("#ocs-test-svg").length).toBe(1);
    const inline = container?.querySelector(".ocs-diagram-canvas");
    expect(inline?.querySelector("#ocs-test-svg")).not.toBeNull();
  });

  it("registers an Esc layer while full screen is open", async () => {
    await mount();
    await act(async () => {
      click("ocs-diagram-fullscreen");
    });
    expect(q("ocs-diagram-overlay")).not.toBeNull();
    await act(async () => {
      closeTop?.();
    });
    expect(q("ocs-diagram-overlay")).toBeNull();
  });
});
