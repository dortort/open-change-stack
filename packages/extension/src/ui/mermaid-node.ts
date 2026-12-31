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

type NodeLinks = Readonly<Record<string, readonly string[]>>;

function markNode(el: Element, key: string, onClick: () => void): void {
  el.setAttribute("data-ocs-node", key);
  el.setAttribute("role", "button");
  if (el instanceof HTMLElement || el instanceof SVGElement) el.style.cursor = "pointer";
  el.addEventListener("click", onClick);
}

export function bindGraphNodes(
  root: ParentNode,
  diagram: Pick<Diagram, "type" | "node_links">,
  renderId: string,
  onNode: (hunkId: string) => void,
): void {
  const links = diagram.node_links;
  const prefix = mermaidNodePrefix(diagram.type, renderId);
  const nodes = root.querySelectorAll<SVGGElement>("g.node, g.nodes > g, .node");
  const bind = (node: SVGGElement, key: string): void => {
    const first = links[key]?.[0];
    if (!first) return;
    markNode(node, key, () => onNode(first));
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
}

export function parseSequenceAliases(source: string): Map<string, string> {
  const re = /^\s*(?:participant|actor)\s+([^\s]+)\s+as\s+(.+?)\s*$/gm;
  const map = new Map<string, string>();
  for (const m of source.matchAll(re)) {
    if (m[1] !== undefined && m[2] !== undefined) map.set(m[1], m[2]);
  }
  return map;
}

export function bindSequenceNodes(
  root: ParentNode,
  nodeLinks: NodeLinks,
  source: string,
  onNode: (hunkId: string) => void,
): void {
  const aliases = parseSequenceAliases(source);
  const candidates = root.querySelectorAll("rect.actor, text.actor");
  for (const key of Object.keys(nodeLinks)) {
    const first = nodeLinks[key]?.[0];
    if (first === undefined) continue;
    const label = aliases.get(key);
    for (const el of candidates) {
      const text = (el.textContent ?? "").trim();
      const nameAttr = el.getAttribute("name");
      const match = nameAttr === key || text === key || (label !== undefined && text === label);
      if (!match) continue;
      markNode(el, key, () => onNode(first));
      const parent = el.parentElement;
      if (parent && parent.tagName.toLowerCase() === "g") markNode(parent, key, () => onNode(first));
    }
  }
}
