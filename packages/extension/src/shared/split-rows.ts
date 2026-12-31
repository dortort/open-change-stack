import type { ParsedLine } from "@open-changestack/schema";

export interface SplitRow {
  left: ParsedLine | null;
  right: ParsedLine | null;
  kind: "context" | "change";
}

export function toSplitRows(lines: readonly ParsedLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line) break;
    if (line.kind === "context") {
      rows.push({ left: line, right: line, kind: "context" });
      i++;
      continue;
    }
    const dels: ParsedLine[] = [];
    while (i < lines.length && lines[i]?.kind === "del") {
      dels.push(lines[i] as ParsedLine);
      i++;
    }
    const adds: ParsedLine[] = [];
    while (i < lines.length && lines[i]?.kind === "add") {
      adds.push(lines[i] as ParsedLine);
      i++;
    }
    const max = Math.max(dels.length, adds.length);
    for (let j = 0; j < max; j++) {
      rows.push({ left: dels[j] ?? null, right: adds[j] ?? null, kind: "change" });
    }
  }
  return rows;
}
