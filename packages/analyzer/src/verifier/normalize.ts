import { QUOTE_MAX_LINES } from "../constants.ts";

export function truncateToLimit(value: string, max: number): { value: string; truncated: boolean } {
  if (value.length <= max) return { value, truncated: false };
  return { value: `${value.slice(0, max - 1)}…`, truncated: true };
}

export function stripQuotedCode(value: string, quoteLines: ReadonlySet<string>): { value: string; removed: boolean } {
  const lines = value.split("\n");
  const out: string[] = [];
  let kept = 0;
  let removed = false;
  for (const line of lines) {
    if (quoteLines.has(line.trim())) {
      if (kept < QUOTE_MAX_LINES) {
        out.push(line);
        kept += 1;
      } else {
        removed = true;
      }
    } else {
      out.push(line);
    }
  }
  if (removed) out.push("[quoted code removed]");
  return { value: out.join("\n"), removed };
}

export function stripQuotedCodeJoint(
  values: string[],
  quoteLines: ReadonlySet<string>,
): { values: string[]; removed: boolean } {
  let kept = 0;
  let removed = false;
  const out = values.map((value) => {
    const lines = value.split("\n");
    const resLines: string[] = [];
    for (const line of lines) {
      if (quoteLines.has(line.trim())) {
        if (kept < QUOTE_MAX_LINES) {
          resLines.push(line);
          kept += 1;
        } else {
          removed = true;
        }
      } else {
        resLines.push(line);
      }
    }
    return resLines.join("\n");
  });
  return { values: out, removed };
}

export function capList(items: string[], maxItems: number, maxItemChars: number): { value: string[]; capped: boolean } {
  let capped = items.length > maxItems;
  const sliced = items.slice(0, maxItems).map((item) => {
    if (item.length > maxItemChars) {
      capped = true;
      return item.slice(0, maxItemChars);
    }
    return item;
  });
  return { value: sliced, capped };
}
