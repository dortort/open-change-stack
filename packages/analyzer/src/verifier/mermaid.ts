import type { Diagram } from "@open-changestack/schema";

export interface MermaidEvaluator {
  evaluate(d: Diagram): Promise<boolean>;
}

const HTML_RE = /<\s*\/?\s*[a-zA-Z!]/;
const STEREOTYPE_RE = /<<\s*(?:choice|fork|join)\s*>>/g;
const BR_RE = /<\s*br\s*\/?\s*>/gi;
const CLICK_RE = /^\s*click\b/im;
const JS_RE = /javascript\s*:/i;
const INIT_RE = /%%\{/;
const LINK_RE = /^\s*links?\s+[^\n:]+:/im;

function hasHtmlTag(mermaid: string): boolean {
  return HTML_RE.test(mermaid.replace(STEREOTYPE_RE, "").replace(BR_RE, ""));
}

const TYPE_MATCH: Record<Diagram["type"], string[]> = {
  sequence: ["sequence"],
  state: ["stateDiagram", "stateDiagram-v2", "state"],
  er: ["er"],
  flowchart: ["flowchart", "flowchart-v2", "flowchart-elk"],
};

function failsTextualChecks(mermaid: string, type: Diagram["type"]): boolean {
  if (mermaid.length < 10 || mermaid.length > 8000) return true;
  if (hasHtmlTag(mermaid)) return true;
  if (CLICK_RE.test(mermaid)) return true;
  if (JS_RE.test(mermaid)) return true;
  if (INIT_RE.test(mermaid)) return true;
  if (type === "sequence" && LINK_RE.test(mermaid)) return true;
  if (mermaid.includes("```")) return true;
  return false;
}

async function installDomGlobals(): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  if (g.document !== undefined && g.window !== undefined) return;
  const { Window } = await import("happy-dom");
  const w = new Window() as unknown as Record<string, unknown>;
  const define = (key: string, value: unknown): void => {
    try {
      g[key] = value;
    } catch {
      Object.defineProperty(g, key, { value, configurable: true, writable: true });
    }
  };
  define("window", w);
  for (const key of ["document", "DOMParser", "Element", "HTMLElement", "Node", "navigator"]) {
    define(key, w[key]);
  }
}

export async function createMermaidEvaluator(): Promise<MermaidEvaluator> {
  await installDomGlobals();
  const mermaid = (await import("mermaid")).default;

  return {
    async evaluate(d: Diagram): Promise<boolean> {
      if (failsTextualChecks(d.mermaid, d.type)) return false;
      let result: false | { diagramType: string };
      try {
        result = await mermaid.parse(d.mermaid, { suppressErrors: true });
      } catch {
        return false;
      }
      if (result === false) return false;
      return TYPE_MATCH[d.type].includes(result.diagramType);
    },
  };
}
