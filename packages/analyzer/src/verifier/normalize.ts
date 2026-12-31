import { splitCodeSpans } from "@open-changestack/schema";
import { QUOTE_MAX_LINES } from "../constants.ts";

const ELLIPSIS = "…";

export type ProtectRange = readonly [number, number];

function codeSpanRanges(value: string): ProtectRange[] {
  const ranges: ProtectRange[] = [];
  let offset = 0;
  for (const seg of splitCodeSpans(value)) {
    if (seg.type === "code") {
      const end = offset + seg.value.length + 2;
      ranges.push([offset, end]);
      offset = end;
    } else {
      offset += seg.value.length;
    }
  }
  return ranges;
}

function mergeRanges(ranges: ProtectRange[]): ProtectRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

export function truncateToLimit(
  value: string,
  max: number,
  protect: readonly ProtectRange[] = [],
): { value: string; truncated: boolean } {
  if (value.length <= max) return { value, truncated: false };

  const ranges = mergeRanges([...codeSpanRanges(value), ...protect]);
  const spanStartAt = (pos: number): number | null => {
    for (const [s, e] of ranges) if (pos > s && pos < e) return s;
    return null;
  };

  const budget = max - 1;
  const minKeep = max * 0.6;
  const finish = (cut: number): { value: string; truncated: boolean } => ({
    value: value.slice(0, cut).replace(/\s+$/, "") + ELLIPSIS,
    truncated: true,
  });

  let sentenceCut = -1;
  for (let i = 0; i < budget; i++) {
    const c = value[i];
    if (c !== "." && c !== "!" && c !== "?") continue;
    if (!/\s/.test(value[i + 1] ?? "")) continue;
    const keep = i + 1;
    if (keep < minKeep || keep > budget) continue;
    if (spanStartAt(keep) !== null) continue;
    if (keep > sentenceCut) sentenceCut = keep;
  }
  if (sentenceCut >= 0) return { value: value.slice(0, sentenceCut) + ELLIPSIS, truncated: true };

  for (let j = Math.min(budget, value.length - 1); j >= minKeep; j--) {
    if (!/\s/.test(value[j] as string)) continue;
    if (spanStartAt(j) !== null) continue;
    return finish(j);
  }

  const start = spanStartAt(budget);
  return finish(start ?? budget);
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

export function capList(
  items: string[],
  maxItems: number,
  maxItemChars: number,
  wordAware = false,
): { value: string[]; capped: boolean } {
  let capped = items.length > maxItems;
  const sliced = items.slice(0, maxItems).map((item) => {
    if (item.length > maxItemChars) {
      capped = true;
      return wordAware ? truncateToLimit(item, maxItemChars).value : item.slice(0, maxItemChars);
    }
    return item;
  });
  return { value: sliced, capped };
}
