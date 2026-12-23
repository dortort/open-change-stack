import type { Diagram } from "@open-changestack/schema";
import { useEffect, useRef, useState } from "react";
import { sanitizeSvg } from "../shared/sanitize.ts";
import { extractMermaidNodeId, mermaidNodePrefix } from "./mermaid-node.ts";

let mermaidReady: Promise<typeof import("mermaid").default> | null = null;

async function getMermaid(): Promise<typeof import("mermaid").default> {
  if (!mermaidReady) {
    mermaidReady = import("mermaid").then((mod) => {
      mod.default.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        htmlLabels: false,
        flowchart: { htmlLabels: false, useMaxWidth: true },
        themeVariables: {
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
          fontSize: "13px",
        },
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
  const [rendered, setRendered] = useState<{ svg: string; renderId: string } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = await getMermaid();
        const renderId = `ocs-mmd-${renderSeq++}`;
        const holder = document.createElement("div");
        holder.style.position = "absolute";
        holder.style.left = "-9999px";
        holder.style.top = "0";
        document.body.appendChild(holder);
        try {
          const { svg } = await mermaid.render(renderId, diagram.mermaid, holder);
          if (!cancelled) setRendered({ svg: sanitizeSvg(svg), renderId });
        } finally {
          holder.remove();
        }
      } catch {
        if (!cancelled) setRendered(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [diagram.mermaid]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root || rendered === null) return;
    const links = diagram.node_links;
    const prefix = mermaidNodePrefix(diagram.type, rendered.renderId);
    const nodes = root.querySelectorAll<SVGGElement>("g.node, g.nodes > g, .node");
    const bind = (node: SVGGElement, key: string): void => {
      const first = links[key]?.[0];
      if (!first) return;
      node.setAttribute("data-ocs-node", key);
      node.style.cursor = "pointer";
      node.addEventListener("click", () => onNodeHunk(first));
    };
    let matchedById = false;
    const unmatched: SVGGElement[] = [];
    for (const node of nodes) {
      const nodeId = prefix !== null ? extractMermaidNodeId(node.id || "", prefix) : null;
      if (nodeId !== null && Object.hasOwn(links, nodeId)) {
        bind(node, nodeId);
        matchedById = true;
      } else {
        unmatched.push(node);
      }
    }
    if (matchedById) return;
    for (const node of unmatched) {
      const label = (node.textContent ?? "").trim();
      if (Object.hasOwn(links, label)) bind(node, label);
    }
  }, [rendered, diagram.node_links, diagram.type, onNodeHunk]);

  if (rendered === null) return null;
  return (
    <div
      className="ocs-diagram"
      data-testid="ocs-diagram"
      ref={containerRef}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: svg is sanitized by DOMPurify svg profile
      dangerouslySetInnerHTML={{ __html: rendered.svg }}
    />
  );
}
