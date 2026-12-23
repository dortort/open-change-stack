import type { Diagram } from "@open-changestack/schema";

const NODE_KIND: Partial<Record<Diagram["type"], string>> = {
  flowchart: "flowchart",
  state: "state",
  er: "entity",
};

export function mermaidNodePrefix(type: Diagram["type"], renderId: string): string | null {
  const kind = NODE_KIND[type];
  return kind ? `${renderId}-${kind}-` : null;
}

export function extractMermaidNodeId(domId: string, prefix: string): string | null {
  if (!domId.startsWith(prefix)) return null;
  const rest = domId.slice(prefix.length);
  const counter = /-\d+$/.exec(rest);
  if (!counter) return null;
  return rest.slice(0, counter.index);
}
