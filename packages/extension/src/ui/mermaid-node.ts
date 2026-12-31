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
export type Cleanup = () => void;

function isStyled(el: Element): el is HTMLElement | SVGElement {
  return el instanceof HTMLElement || el instanceof SVGElement;
}

function applyNodeAttrs(el: Element, key: string): Cleanup {
  el.setAttribute("data-ocs-node", key);
  el.setAttribute("role", "button");
  if (isStyled(el)) el.style.cursor = "pointer";
  return () => {
    el.removeAttribute("data-ocs-node");
    el.removeAttribute("role");
    if (isStyled(el)) el.style.removeProperty("cursor");
  };
}

function markNode(el: Element, key: string, onClick: () => void): Cleanup {
  const undoAttrs = applyNodeAttrs(el, key);
  const handler = (): void => onClick();
  el.addEventListener("click", handler);
  return () => {
    el.removeEventListener("click", handler);
    undoAttrs();
  };
}

function compose(cleanups: Cleanup[]): Cleanup {
  return () => {
    for (const c of cleanups) c();
  };
}

export function bindGraphNodes(
  root: ParentNode,
  diagram: Pick<Diagram, "type" | "node_links">,
  renderId: string,
  onNode: (hunkId: string) => void,
): Cleanup {
  const links = diagram.node_links;
  const prefix = mermaidNodePrefix(diagram.type, renderId);
  const nodes = root.querySelectorAll<SVGGElement>("g.node, g.nodes > g, .node");
  const cleanups: Cleanup[] = [];
  const bind = (node: SVGGElement, key: string): void => {
    const first = links[key]?.[0];
    if (!first) return;
    cleanups.push(markNode(node, key, () => onNode(first)));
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
  if (!matchedById) {
    for (const node of unmatched) {
      const label = (node.textContent ?? "").trim();
      if (Object.hasOwn(links, label)) bind(node, label);
    }
  }
  return compose(cleanups);
}

export function parseSequenceAliases(source: string): Map<string, string> {
  const re = /^\s*(?:participant|actor)\s+([^\s]+)\s+as\s+(.+?)\s*$/gm;
  const map = new Map<string, string>();
  for (const m of source.matchAll(re)) {
    if (m[1] !== undefined && m[2] !== undefined) map.set(m[1], m[2]);
  }
  return map;
}

function actorGroupOf(el: Element): Element {
  const parent = el.parentElement;
  return parent && parent.tagName.toLowerCase() === "g" ? parent : el;
}

export function bindSequenceNodes(
  root: ParentNode,
  nodeLinks: NodeLinks,
  source: string,
  onNode: (hunkId: string) => void,
): Cleanup {
  const aliases = parseSequenceAliases(source);
  const keys = Object.keys(nodeLinks).filter((k) => nodeLinks[k]?.[0] !== undefined);
  const labelToKeys = new Map<string, string[]>();
  for (const k of keys) {
    const label = aliases.get(k);
    if (label !== undefined) labelToKeys.set(label, [...(labelToKeys.get(label) ?? []), k]);
  }

  // Group the actor rect/text candidates by their actor group so each actor is resolved once.
  const groups = new Map<Element, Element[]>();
  for (const el of root.querySelectorAll("rect.actor, text.actor")) {
    const group = actorGroupOf(el);
    groups.set(group, [...(groups.get(group) ?? []), el]);
  }

  const infos = [...groups].map(([group, members]) => ({
    group,
    members,
    all: [group, ...members],
    text: (group.textContent ?? "").trim(),
  }));

  const assigned = new Map<Element, string>();
  const boundByName = new Set<string>();
  // Phase 1: name attribute equal to a key (resolve every group before the label fallback runs).
  for (const info of infos) {
    for (const el of info.all) {
      const name = el.getAttribute("name");
      if (name !== null && keys.includes(name)) {
        assigned.set(info.group, name);
        boundByName.add(name);
        break;
      }
    }
  }
  // Phase 2: text equal to a key.
  for (const info of infos) {
    if (!assigned.has(info.group) && keys.includes(info.text)) assigned.set(info.group, info.text);
  }
  // Phase 3: alias label fallback, never to a key already bound by name.
  for (const info of infos) {
    if (assigned.has(info.group)) continue;
    const candidates = (labelToKeys.get(info.text) ?? []).filter((k) => !boundByName.has(k));
    if (candidates.length === 1 && candidates[0] !== undefined) assigned.set(info.group, candidates[0]);
  }

  const cleanups: Cleanup[] = [];
  for (const info of infos) {
    const key = assigned.get(info.group);
    if (key === undefined) continue;
    const first = nodeLinks[key]?.[0];
    if (first === undefined) continue;
    cleanups.push(markNode(info.group, key, () => onNode(first)));
    for (const el of info.members) {
      if (el !== info.group) cleanups.push(applyNodeAttrs(el, key));
    }
  }
  return compose(cleanups);
}
