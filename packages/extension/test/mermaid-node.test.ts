import { describe, expect, it, vi } from "vitest";
import { bindSequenceNodes, extractMermaidNodeId, mermaidNodePrefix } from "../src/ui/mermaid-node.ts";

describe("mermaidNodePrefix", () => {
  it("builds the per-type prefix anchored on the render id", () => {
    expect(mermaidNodePrefix("flowchart", "ocs-mmd-0")).toBe("ocs-mmd-0-flowchart-");
    expect(mermaidNodePrefix("state", "ocs-mmd-1")).toBe("ocs-mmd-1-state-");
    expect(mermaidNodePrefix("er", "ocs-mmd-2")).toBe("ocs-mmd-2-entity-");
    expect(mermaidNodePrefix("sequence", "ocs-mmd-3")).toBeNull();
  });
});

describe("extractMermaidNodeId", () => {
  const prefix = "ocs-mmd-0-flowchart-";

  it("strips the known prefix and trailing counter to the exact identifier", () => {
    expect(extractMermaidNodeId("ocs-mmd-0-flowchart-a_b-0", prefix)).toBe("a_b");
  });

  it("keeps an identifier that contains a dash", () => {
    expect(extractMermaidNodeId("ocs-mmd-0-flowchart-prefix-a_b-1", prefix)).toBe("prefix-a_b");
  });

  it("keeps an identifier that is the word flowchart", () => {
    expect(extractMermaidNodeId("ocs-mmd-0-flowchart-flowchart-2", prefix)).toBe("flowchart");
  });

  it("returns null for a different render id prefix", () => {
    expect(extractMermaidNodeId("ocs-mmd-1-flowchart-a_b-0", prefix)).toBeNull();
  });

  it("returns null when there is no trailing counter", () => {
    expect(extractMermaidNodeId("ocs-mmd-0-flowchart-a_b", prefix)).toBeNull();
  });
});

describe("overlapping keys resolve by exact identifier, not suffix", () => {
  const prefix = mermaidNodePrefix("flowchart", "ocs-mmd-0") as string;
  // keys deliberately ordered so a suffix match on "a_b" would win first
  const keys = ["a_b", "prefix-a_b"];
  const resolve = (domId: string): string | null => {
    const id = extractMermaidNodeId(domId, prefix);
    return id !== null && keys.includes(id) ? id : null;
  };

  it("binds the prefix-a_b node to prefix-a_b, not a_b", () => {
    expect(resolve("ocs-mmd-0-flowchart-prefix-a_b-1")).toBe("prefix-a_b");
  });

  it("binds the a_b node to a_b", () => {
    expect(resolve("ocs-mmd-0-flowchart-a_b-0")).toBe("a_b");
  });
});

describe("bindSequenceNodes", () => {
  function actorRoot(entries: Array<{ text: string; name?: string | null }>): HTMLElement {
    const root = document.createElement("div");
    for (const e of entries) {
      const g = document.createElement("div");
      g.setAttribute("data-g", "1");
      const text = document.createElement("div");
      text.setAttribute("class", "actor");
      // querySelector "text.actor" matches by tag name; build an actual <text> via innerHTML
      g.innerHTML = `<g><text class="actor"${e.name != null ? ` name="${e.name}"` : ""}>${e.text}</text></g>`;
      root.appendChild(g);
    }
    return root;
  }

  it("binds a plain participant by its name and text", () => {
    const root = actorRoot([{ text: "Client", name: "Client" }]);
    const onNode = vi.fn();
    bindSequenceNodes(root, { Client: ["h1"] }, "sequenceDiagram\n  participant Client", onNode);
    const el = root.querySelector("text.actor");
    expect(el?.getAttribute("data-ocs-node")).toBe("Client");
    el?.dispatchEvent(new Event("click"));
    expect(onNode).toHaveBeenCalledWith("h1");
  });

  it("binds an aliased participant by the node_links key matching the name attribute", () => {
    const root = actorRoot([{ text: "Limiter", name: "L" }]);
    const onNode = vi.fn();
    bindSequenceNodes(root, { L: ["h2"] }, "sequenceDiagram\n  participant L as Limiter", onNode);
    expect(root.querySelector("text.actor")?.getAttribute("data-ocs-node")).toBe("L");
  });

  it("falls back to the alias label when the name attribute was stripped", () => {
    const root = actorRoot([{ text: "Limiter", name: null }]);
    const onNode = vi.fn();
    bindSequenceNodes(root, { L: ["h2"] }, "sequenceDiagram\n  participant L as Limiter", onNode);
    const el = root.querySelector("text.actor");
    expect(el?.getAttribute("data-ocs-node")).toBe("L");
    el?.dispatchEvent(new Event("click"));
    expect(onNode).toHaveBeenCalledWith("h2");
  });

  it("marks the parent g as well as the actor element", () => {
    const root = actorRoot([{ text: "Client", name: "Client" }]);
    bindSequenceNodes(root, { Client: ["h1"] }, "sequenceDiagram\n  participant Client", vi.fn());
    const text = root.querySelector("text.actor");
    expect(text?.parentElement?.getAttribute("data-ocs-node")).toBe("Client");
  });
});
