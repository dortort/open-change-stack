import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../src/ui/components/ui/tooltip.tsx";
import { OverviewView } from "../src/ui/OverviewView.tsx";

type BlastRadius = ChangeStackArtifactV1["overview"]["blast_radius"];

let root: Root | null = null;
let container: HTMLElement | null = null;

function render(blastRadius: BlastRadius): void {
  const artifact = {
    overview: {
      headline: "headline",
      narrative: "narrative",
      risk_level: "low",
      blast_radius: blastRadius,
    },
    snapshot: { head_sha: "abcdef0123456789" },
    findings: [],
  } as unknown as ChangeStackArtifactV1;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      createElement(TooltipProvider, null, createElement(OverviewView, { artifact, layers: [], onOpenLayer: vi.fn() })),
    );
  });
}

function dds(): HTMLElement[] {
  return Array.from(container?.querySelectorAll("dd") ?? []);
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

describe("OverviewView blast radius", () => {
  it("escapes each item on its own so an unmatched backtick does not pair across items", () => {
    render({ affected_modules: [], upstream_callers: [], breaking_risks: ["old `", "new `"] });
    const breaking = dds()[2];
    expect(breaking?.querySelector("code")).toBeNull();
    expect(breaking?.textContent).toBe("old `; new `");
  });

  it("renders each item's own span and keeps the separator as plain text", () => {
    render({ affected_modules: ["`a`", "`b`"], upstream_callers: [], breaking_risks: [] });
    const affected = dds()[0];
    const codes = affected?.querySelectorAll("code") ?? [];
    expect(codes).toHaveLength(2);
    expect(codes[0]?.textContent).toBe("a");
    expect(codes[1]?.textContent).toBe("b");
    expect(affected?.textContent).toBe("a, b");
  });

  it("shows none for an empty list", () => {
    render({ affected_modules: [], upstream_callers: [], breaking_risks: [] });
    expect(dds()[0]?.textContent).toBe("none");
  });
});
