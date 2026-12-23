import { describe, expect, it } from "vitest";
import { extractMermaidNodeId, mermaidNodePrefix } from "../src/ui/mermaid-node.ts";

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
