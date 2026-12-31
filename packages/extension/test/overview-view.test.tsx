import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../src/ui/components/ui/tooltip.tsx";
import type { DisplayLayer } from "../src/ui/model.ts";
import { OverviewView } from "../src/ui/OverviewView.tsx";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test-support", "fixtures");
function fixture(name: string): ChangeStackArtifactV1 {
  return JSON.parse(readFileSync(join(FIX, name), "utf8")) as ChangeStackArtifactV1;
}

let root: Root | null = null;
let container: HTMLElement | null = null;

function layer(
  id: string,
  order: number,
  rationale: string,
  dependsOn: NonNullable<DisplayLayer["dependsOn"]> = [],
): DisplayLayer {
  return {
    id,
    cohortId: "c",
    order,
    title: `Layer ${order}`,
    rationale,
    risk: "low",
    isGenerated: false,
    isVirtual: false,
    diagram: null,
    files: [],
    hunks: [],
    stats: { files: 1, additions: 2, deletions: 1 },
    findings: [],
    moves: [],
    dependsOn,
  };
}

function render(artifact: ChangeStackArtifactV1, layers: DisplayLayer[]): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(TooltipProvider, null, createElement(OverviewView, { artifact, layers, onOpenLayer: vi.fn() })),
    ),
  );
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

describe("OverviewView summary and key points", () => {
  it("renders summary and key points from sample-v1_1", () => {
    const artifact = fixture("sample-v1_1.artifact.json");
    render(artifact, []);
    expect(q("ocs-overview-summary")?.textContent).toContain("burst allowance");
    const items = q("ocs-overview-key-points")?.querySelectorAll("li") ?? [];
    expect(items).toHaveLength(artifact.overview.key_points?.length ?? 0);
    expect(items.length).toBeGreaterThan(0);
  });
});

describe("OverviewView narrative fallback", () => {
  it("renders the narrative and no summary when summary is absent", () => {
    const artifact = fixture("sample.artifact.json");
    render(artifact, []);
    expect(q("ocs-overview-summary")).toBeNull();
    expect(container?.textContent).toContain("The rate limit policy gains a burst field");
  });

  it("splits paragraphs, renders bullets and clamps long narratives behind a toggle", () => {
    const base = fixture("sample.artifact.json");
    const narrative = `First paragraph here.\n\n• one bullet\n• two bullet\n\n${"x".repeat(650)}`;
    const artifact = {
      ...base,
      overview: { ...base.overview, summary: undefined, narrative },
    } as ChangeStackArtifactV1;
    render(artifact, []);
    expect(q("ocs-overview-summary")).toBeNull();
    expect(container?.querySelectorAll("p").length).toBeGreaterThanOrEqual(2);
    expect(container?.querySelectorAll("li").length).toBe(2);
    const toggle = q<HTMLButtonElement>("ocs-overview-narrative-toggle");
    expect(toggle?.textContent).toBe("Show more");
    act(() => toggle?.click());
    expect(q("ocs-overview-narrative-toggle")?.textContent).toBe("Show less");
  });

  it("does not merge a code span across a line break in a paragraph", () => {
    const base = fixture("sample.artifact.json");
    const narrative = "lead text `foo\nbar` more text";
    const artifact = {
      ...base,
      overview: { ...base.overview, summary: undefined, narrative },
    } as ChangeStackArtifactV1;
    render(artifact, []);
    expect(container?.querySelector("code")).toBeNull();
    expect(container?.textContent?.replace(/\s+/g, " ")).toContain("`foo bar`");
  });

  // Mirror Stage D's truncateToLimit: keep max - 1 chars and append an ellipsis.
  function truncate(value: string, max: number): string {
    return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
  }

  function renderWithKeyPoints(keyPoints: string[], narrative: string): void {
    const base = fixture("sample.artifact.json");
    const artifact = {
      ...base,
      overview: { ...base.overview, summary: undefined, narrative, key_points: keyPoints },
    } as ChangeStackArtifactV1;
    render(artifact, []);
  }

  function assertKeyPointsRenderOnce(keyPoints: string[]): void {
    const items = q("ocs-overview-key-points")?.querySelectorAll("li") ?? [];
    expect(Array.from(items).map((li) => li.textContent)).toEqual(keyPoints);
    for (const point of keyPoints) {
      expect((container?.textContent ?? "").split(point).length - 1).toBe(1);
    }
  }

  it("drops a trailing bullet that Stage D truncated with an ellipsis", () => {
    const keyPoints = [
      "The token store admits bursts.",
      "Session validation moved to middleware.",
      "Clients may retry the request twice.",
    ];
    const composed = `Body paragraph stays.\n• ${keyPoints[0]}\n• ${keyPoints[1]}\n• ${keyPoints[2]}`;
    const narrative = truncate(composed, composed.length - 10);
    expect(narrative.endsWith("…")).toBe(true);
    renderWithKeyPoints(keyPoints, narrative);
    assertKeyPointsRenderOnce(keyPoints);
    expect(container?.textContent).toContain("Body paragraph stays.");
    expect(container?.textContent).not.toContain("…");
  });

  it("drops a full trailing bullet that has no ellipsis", () => {
    const keyPoints = ["The token store admits bursts.", "Session validation moved to middleware."];
    const narrative = `Body paragraph stays.\n• ${keyPoints[0]}\n• ${keyPoints[1]}`;
    renderWithKeyPoints(keyPoints, narrative);
    assertKeyPointsRenderOnce(keyPoints);
    expect(container?.textContent).toContain("Body paragraph stays.");
  });
});

describe("OverviewView rows", () => {
  it("toggles a long rationale", () => {
    const base = fixture("sample-v1_1.artifact.json");
    render(base, [layer("layer-core", 2, "y".repeat(240))]);
    const more = q<HTMLButtonElement>("ocs-overview-layer-more-layer-core");
    expect(more?.textContent).toBe("Show more");
    act(() => more?.click());
    expect(q("ocs-overview-layer-more-layer-core")?.textContent).toBe("Show less");
  });

  it("nests no interactive element inside another", () => {
    const base = fixture("sample-v1_1.artifact.json");
    render(base, [
      layer("layer-policy", 1, "short"),
      layer("layer-core", 2, "z".repeat(240), [{ id: "layer-policy", order: 1, title: "Policy" }]),
    ]);
    expect(q("ocs-overview-row-layer-core")).not.toBeNull();
    expect(q("ocs-overview-dep-layer-core-layer-policy")).not.toBeNull();
    for (const btn of container?.querySelectorAll("button") ?? []) {
      expect(btn.querySelector("button, a, input, select, textarea")).toBeNull();
    }
  });
});
