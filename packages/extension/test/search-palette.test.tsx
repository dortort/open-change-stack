import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SearchDoc } from "../src/shared/search.ts";
import { SearchPalette } from "../src/ui/SearchPalette.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

function render(docs: SearchDoc[]): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(createElement(SearchPalette, { docs, onSelect: vi.fn(), onClose: vi.fn() }));
  });
}

function typeQuery(value: string): void {
  const input = container?.querySelector<HTMLInputElement>('[data-testid="ocs-search-input"]');
  if (!input) throw new Error("no search input");
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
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

describe("SearchPalette result titles", () => {
  it("shows a file path verbatim but renders spans for model-written kinds", () => {
    const docs: SearchDoc[] = [
      {
        id: "file:src/`legacy`/handler.ts",
        kind: "file",
        title: "src/`legacy`/handler.ts",
        text: "src/`legacy`/handler.ts",
        layerId: "l1",
        hunkId: "h1",
      },
      { id: "layer:l1", kind: "layer", title: "handler `legacy` cleanup", text: "handler work", layerId: "l1" },
    ];
    render(docs);
    typeQuery("handler");

    const buttons = Array.from(container?.querySelectorAll<HTMLElement>('[data-testid^="ocs-search-result-"]') ?? []);
    const fileBtn = buttons.find((b) => b.textContent?.includes("src/"));
    const layerBtn = buttons.find((b) => b.textContent?.includes("cleanup"));
    expect(fileBtn).toBeDefined();
    expect(layerBtn).toBeDefined();

    expect(fileBtn?.querySelector("code")).toBeNull();
    expect(fileBtn?.querySelector(".truncate")?.textContent).toBe("src/`legacy`/handler.ts");

    expect(layerBtn?.querySelector("code")?.textContent).toBe("legacy");
  });
});
