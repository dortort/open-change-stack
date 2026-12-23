import type { Diagram } from "@open-changestack/schema";
import { useEffect, useRef, useState } from "react";
import { sanitizeSvg } from "../shared/sanitize.ts";

let mermaidReady: Promise<typeof import("mermaid").default> | null = null;

async function getMermaid(): Promise<typeof import("mermaid").default> {
  if (!mermaidReady) {
    mermaidReady = import("mermaid").then((mod) => {
      mod.default.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });
      return mod.default;
    });
  }
  return mermaidReady;
}

let renderSeq = 0;

interface DiagramViewProps {
  diagram: Diagram;
  onNodeHunk: (hunkId: string) => void;
}

export function DiagramView({ diagram, onNodeHunk }: DiagramViewProps): React.JSX.Element | null {
  const [svg, setSvg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = await getMermaid();
        const id = `ocs-mmd-${renderSeq++}`;
        const holder = document.createElement("div");
        holder.style.position = "absolute";
        holder.style.left = "-9999px";
        holder.style.top = "0";
        document.body.appendChild(holder);
        try {
          const { svg: rendered } = await mermaid.render(id, diagram.mermaid, holder);
          if (!cancelled) setSvg(sanitizeSvg(rendered));
        } finally {
          holder.remove();
        }
      } catch {
        if (!cancelled) setSvg(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [diagram.mermaid]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || svg === null) return;
    const nodes = root.querySelectorAll<SVGGElement>("g.node, g.nodes > g, .node");
    for (const node of nodes) {
      const rawId = node.id || "";
      const idNoCounter = rawId.replace(/-\d+$/, "");
      const label = (node.textContent ?? "").trim();
      for (const [key, hunkIds] of Object.entries(diagram.node_links)) {
        const first = hunkIds[0];
        if (!first) continue;
        if (rawId === key || idNoCounter === key || idNoCounter.endsWith(`-${key}`) || label === key) {
          node.setAttribute("data-ocs-node", key);
          node.style.cursor = "pointer";
          node.addEventListener("click", () => onNodeHunk(first));
          break;
        }
      }
    }
  }, [svg, diagram.node_links, onNodeHunk]);

  if (svg === null) return null;
  return (
    <div
      className="ocs-diagram"
      data-testid="ocs-diagram"
      ref={containerRef}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: svg is sanitized by DOMPurify svg profile
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
