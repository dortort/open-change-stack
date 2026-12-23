const CATEGORY_KEYWORDS: Array<{ category: 0 | 1 | 2 | 3; words: string[] }> = [
  { category: 0, words: ["schema", "schemas", "types", "model", "models", "migration", "migrations"] },
  { category: 1, words: ["core", "domain", "lib", "libs"] },
  { category: 2, words: ["api", "route", "routes", "handler", "handlers", "middleware"] },
  { category: 3, words: ["ui", "component", "components", "page", "pages", "view", "views"] },
];

function isTestPath(segments: string[], filename: string): boolean {
  if (segments.some((s) => s === "__tests__" || s === "test" || s === "tests" || s === "spec" || s === "specs")) {
    return true;
  }
  return /\.(test|spec)\./.test(filename) || /_(test|spec)\./.test(filename);
}

export function pathCategory(path: string): 0 | 1 | 2 | 3 | 4 | 5 {
  const parts = path.split("/");
  const filename = parts[parts.length - 1] ?? path;
  const dirSegments = parts.slice(0, -1).map((s) => s.toLowerCase());
  const stem = filename.toLowerCase().split(".")[0] ?? "";
  const segments = [...dirSegments, stem];
  if (isTestPath(dirSegments, filename.toLowerCase())) return 4;
  for (const { category, words } of CATEGORY_KEYWORDS) {
    if (segments.some((s) => words.includes(s))) return category;
  }
  return 5;
}

function compareNodes(a: string, b: string): number {
  const ca = pathCategory(a);
  const cb = pathCategory(b);
  if (ca !== cb) return ca - cb;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function kahnReadingOrder(nodes: string[], edges: Array<[from: string, to: string]>): string[] {
  const nodeSet = new Set(nodes);
  const importsOf = new Map<string, Set<string>>();
  const importedBy = new Map<string, Set<string>>();
  for (const node of nodes) {
    importsOf.set(node, new Set());
    importedBy.set(node, new Set());
  }
  for (const [from, to] of edges) {
    if (from === to || !nodeSet.has(from) || !nodeSet.has(to)) continue;
    importsOf.get(from)?.add(to);
    importedBy.get(to)?.add(from);
  }

  const inDegree = new Map<string, number>();
  for (const node of nodes) inDegree.set(node, importsOf.get(node)?.size ?? 0);

  const placed = new Set<string>();
  const order: string[] = [];

  while (order.length < nodes.length) {
    const remaining = nodes.filter((n) => !placed.has(n));
    const ready = remaining.filter((n) => (inDegree.get(n) ?? 0) === 0);
    const pool = ready.length > 0 ? ready : remaining;
    let best = pool[0] as string;
    for (const candidate of pool) {
      if (ready.length === 0) {
        const di = inDegree.get(candidate) ?? 0;
        const db = inDegree.get(best) ?? 0;
        if (di < db || (di === db && compareNodes(candidate, best) < 0)) best = candidate;
      } else if (compareNodes(candidate, best) < 0) {
        best = candidate;
      }
    }
    placed.add(best);
    order.push(best);
    for (const importer of importedBy.get(best) ?? []) {
      if (!placed.has(importer)) inDegree.set(importer, (inDegree.get(importer) ?? 1) - 1);
    }
  }

  return order;
}
