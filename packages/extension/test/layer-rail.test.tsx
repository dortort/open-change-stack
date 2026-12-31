import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LayerRail } from "../src/ui/LayerRail.tsx";
import type { DisplayCohort, DisplayLayer } from "../src/ui/model.ts";

let root: Root | null = null;
let container: HTMLElement | null = null;

function layer(
  id: string,
  order: number,
  title: string,
  stats: DisplayLayer["stats"],
  dependsOn: NonNullable<DisplayLayer["dependsOn"]>,
): DisplayLayer {
  return {
    id,
    cohortId: "c",
    order,
    title,
    rationale: "r",
    risk: "low",
    isGenerated: false,
    isVirtual: false,
    diagram: null,
    files: [],
    hunks: [],
    stats,
    findings: [],
    moves: [],
    dependsOn,
  };
}

const POLICY = layer("layer-policy", 1, "Rate limit policy model", { files: 1, additions: 2, deletions: 0 }, []);
const CORE = layer(
  "layer-core",
  2,
  "Token store and session middleware is a very long title that will wrap across two lines in the rail",
  { files: 2, additions: 5, deletions: 1 },
  [{ id: "layer-policy", order: 1, title: "Rate limit policy model" }],
);

function render(): { onSelectLayer: ReturnType<typeof vi.fn> } {
  const onSelectLayer = vi.fn();
  const cohorts: DisplayCohort[] = [{ id: "c", order: 1, title: "Rate limiting", layers: [POLICY, CORE] }];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(LayerRail, {
        cohorts,
        layers: [POLICY, CORE],
        activeLayerId: null,
        viewed: new Set<string>(),
        onSelectLayer,
        onToggleLayerViewed: vi.fn(),
      }),
    ),
  );
  return { onSelectLayer };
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

describe("LayerRail", () => {
  it("shows the stats line with pluralised file counts", () => {
    render();
    expect(q("ocs-layer-stats-layer-core")?.textContent).toBe("2 files · +5 −1");
    expect(q("ocs-layer-stats-layer-policy")?.textContent).toBe("1 file · +2 −0");
  });

  it("renders dependency chips as siblings of the select button, not nested inside it", () => {
    const { onSelectLayer } = render();
    const selectBtn = q<HTMLButtonElement>("ocs-layer-layer-core");
    const chip = q<HTMLButtonElement>("ocs-layer-dep-layer-core-layer-policy");
    expect(chip?.textContent).toBe("Layer 1");
    expect(chip?.getAttribute("title")).toBe("Rate limit policy model");
    expect(selectBtn?.contains(chip ?? null)).toBe(false);
    act(() => chip?.click());
    expect(onSelectLayer).toHaveBeenCalledWith("layer-policy");
  });

  it("clamps the title to two lines and exposes the full title as a tooltip", () => {
    render();
    const name = container?.querySelector<HTMLElement>('[data-testid="ocs-layer-layer-core"] .ocs-layer-name');
    expect(name).not.toBeNull();
    expect(name?.getAttribute("title")).toBe(`2. ${CORE.title}`);
  });
});
