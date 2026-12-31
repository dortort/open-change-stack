import type { HunkCoords } from "./hunk-id.ts";

export const HUNK_ID_SOURCE = "h_[0-9a-f]{12}";
export const ID_BEFORE = "(?<![\\w./-])";
export const ID_AFTER = "(?![\\w/-]|\\.\\w)";

export function hunkIdTokenRe(): RegExp {
  return new RegExp(ID_BEFORE + HUNK_ID_SOURCE + ID_AFTER, "g");
}

const HUNK_ID_EXACT = /^h_[0-9a-f]{12}$/;

export function isHunkId(s: string): boolean {
  return HUNK_ID_EXACT.test(s);
}

export function hunkLabel(path: string, coords: HunkCoords): string {
  const { oldStart, oldLines, newStart, newLines } = coords;
  if (newLines > 0) {
    const a = newStart;
    const b = newStart + newLines - 1;
    return a === b ? `${path} line ${a}` : `${path} lines ${a}-${b}`;
  }
  const a = oldStart;
  const b = oldStart + Math.max(oldLines, 1) - 1;
  return a === b ? `${path} old line ${a}` : `${path} old lines ${a}-${b}`;
}

export function layerLabel(order: number): string {
  return `layer ${order}`;
}

export type IdKind = "label" | "hunk" | "move" | "layer" | "finding" | "cohort";

const KIND_PRECEDENCE: Record<IdKind, number> = {
  label: 0,
  hunk: 1,
  move: 2,
  layer: 3,
  finding: 4,
  cohort: 5,
};

const PREFIX_SOURCE: Partial<Record<IdKind, string>> = {
  layer: "[Ll]ayers?\\s+",
  finding: "[Ff]indings?\\s+",
  cohort: "[Cc]ohorts?\\s+",
  move: "[Mm]oves?\\s+",
};

export function idMatchMode(id: string, kind: IdKind): "bare" | "prefixed" | null {
  if (kind === "label") return "bare";
  if (kind === "hunk") return isHunkId(id) ? "bare" : null;
  if (isHunkId(id)) return null;
  if (id.length < 2) return null;
  const hasDigit = /[0-9]/.test(id);
  if (!hasDigit && !id.includes("-") && !id.includes("_")) return null;
  const lower = id.toLowerCase();
  if (hasDigit || lower.startsWith(`${kind}-`) || lower.startsWith(`${kind}_`)) return "bare";
  return "prefixed";
}

export interface IdCandidate {
  kind: IdKind;
  id: string;
}

export type IdScanToken =
  | { type: "text"; value: string }
  | { type: "id"; kind: IdKind; id: string; raw: string; prefixed: boolean; sentenceStart: boolean }
  | { type: "unknown-hunk"; raw: string };

export interface CodeSpanToken {
  type: "text" | "code";
  value: string;
}

const MAX_SPAN_LEN = 200;

export function splitCodeSpans(input: string): CodeSpanToken[] {
  const tokens: CodeSpanToken[] = [];
  const n = input.length;
  let text = "";
  const flush = (): void => {
    if (text.length > 0) {
      tokens.push({ type: "text", value: text });
      text = "";
    }
  };
  let i = 0;
  while (i < n) {
    if (input[i] === "`" && input[i - 1] !== "`") {
      const start = i + 1;
      let j = start;
      while (j < n && input[j] !== "`" && input[j] !== "\n" && input[j] !== "\r") j++;
      const len = j - start;
      if (j < n && input[j] === "`" && len >= 1 && len <= MAX_SPAN_LEN && input[j + 1] !== "`") {
        flush();
        tokens.push({ type: "code", value: input.slice(start, j) });
        i = j + 1;
        continue;
      }
    }
    text += input[i];
    i++;
  }
  flush();
  return tokens;
}

interface Prepared {
  kind: IdKind;
  id: string;
  mode: "bare" | "prefixed";
  prefixRe: RegExp | null;
}

interface Match {
  kind: IdKind;
  id: string;
  raw: string;
  prefixed: boolean;
}

function beforeOk(text: string, pos: number): boolean {
  if (pos === 0) return true;
  return !/[\w./-]/.test(text[pos - 1] as string);
}

function afterOk(text: string, end: number): boolean {
  const c = text[end];
  if (c === undefined) return true;
  if (/[\w/-]/.test(c)) return false;
  if (c === "." && /\w/.test(text[end + 1] ?? "")) return false;
  return true;
}

function better(a: Match | null, b: Match): Match {
  if (a === null) return b;
  if (b.raw.length !== a.raw.length) return b.raw.length > a.raw.length ? b : a;
  return KIND_PRECEDENCE[b.kind] < KIND_PRECEDENCE[a.kind] ? b : a;
}

function bestMatchAt(text: string, pos: number, prepared: Prepared[]): Match | null {
  if (!beforeOk(text, pos)) return null;
  let best: Match | null = null;
  for (const p of prepared) {
    if (p.prefixRe !== null) {
      p.prefixRe.lastIndex = pos;
      const pm = p.prefixRe.exec(text);
      if (pm !== null && pm.index === pos) {
        const idStart = pos + pm[0].length;
        if (text.startsWith(p.id, idStart) && afterOk(text, idStart + p.id.length)) {
          best = better(best, { kind: p.kind, id: p.id, raw: pm[0] + p.id, prefixed: true });
        }
      }
    }
    if (p.mode === "bare" && text.startsWith(p.id, pos) && afterOk(text, pos + p.id.length)) {
      best = better(best, { kind: p.kind, id: p.id, raw: p.id, prefixed: false });
    }
  }
  return best;
}

export function scanIdRefs(text: string, candidates: IdCandidate[]): IdScanToken[] {
  const prepared: Prepared[] = [];
  for (const c of candidates) {
    const mode = idMatchMode(c.id, c.kind);
    if (mode === null) continue;
    const src = PREFIX_SOURCE[c.kind];
    prepared.push({ kind: c.kind, id: c.id, mode, prefixRe: src === undefined ? null : new RegExp(src, "y") });
  }

  const hunkStarts = new Map<number, number>();
  for (const m of text.matchAll(hunkIdTokenRe())) {
    if (m.index !== undefined) hunkStarts.set(m.index, m[0].length);
  }

  const tokens: IdScanToken[] = [];
  let textBuf = "";
  const flush = (): void => {
    if (textBuf.length > 0) {
      tokens.push({ type: "text", value: textBuf });
      textBuf = "";
    }
  };

  let pos = 0;
  while (pos < text.length) {
    const best = bestMatchAt(text, pos, prepared);
    if (best !== null) {
      flush();
      const sentenceStart =
        pos === 0 || /[.!?]\s+$/.test(text.slice(0, pos)) || (best.prefixed && /^[A-Z]/.test(best.raw));
      tokens.push({
        type: "id",
        kind: best.kind,
        id: best.id,
        raw: best.raw,
        prefixed: best.prefixed,
        sentenceStart,
      });
      pos += best.raw.length;
      continue;
    }
    const hunkLen = hunkStarts.get(pos);
    if (hunkLen !== undefined) {
      flush();
      tokens.push({ type: "unknown-hunk", raw: text.slice(pos, pos + hunkLen) });
      pos += hunkLen;
      continue;
    }
    textBuf += text[pos];
    pos += 1;
  }
  flush();
  return tokens;
}
