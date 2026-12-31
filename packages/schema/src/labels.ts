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

interface PrefixKind {
  kind: IdKind;
  prefixRe: RegExp;
  byId: Set<string>;
  lengths: number[];
}

interface PreparedSet {
  bareById: Map<string, IdKind[]>;
  bareLengths: number[];
  prefixKinds: PrefixKind[];
}

const prepCache = new WeakMap<readonly IdCandidate[], PreparedSet>();

function prepareCandidates(candidates: readonly IdCandidate[]): PreparedSet {
  const cached = prepCache.get(candidates);
  if (cached !== undefined) return cached;
  const bareById = new Map<string, IdKind[]>();
  const bareLen = new Set<number>();
  const kindMap = new Map<IdKind, { byId: Set<string>; lengths: Set<number> }>();
  for (const c of candidates) {
    const mode = idMatchMode(c.id, c.kind);
    if (mode === null) continue;
    if (mode === "bare") {
      const kinds = bareById.get(c.id);
      if (kinds === undefined) bareById.set(c.id, [c.kind]);
      else if (!kinds.includes(c.kind)) kinds.push(c.kind);
      bareLen.add(c.id.length);
    }
    if (PREFIX_SOURCE[c.kind] !== undefined) {
      let k = kindMap.get(c.kind);
      if (k === undefined) {
        k = { byId: new Set(), lengths: new Set() };
        kindMap.set(c.kind, k);
      }
      k.byId.add(c.id);
      k.lengths.add(c.id.length);
    }
  }
  const prefixKinds: PrefixKind[] = [];
  for (const [kind, v] of kindMap) {
    prefixKinds.push({
      kind,
      prefixRe: new RegExp(PREFIX_SOURCE[kind] as string, "y"),
      byId: v.byId,
      lengths: [...v.lengths],
    });
  }
  const set: PreparedSet = { bareById, bareLengths: [...bareLen], prefixKinds };
  prepCache.set(candidates, set);
  return set;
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

function bestMatchAt(text: string, pos: number, prep: PreparedSet): Match | null {
  if (!beforeOk(text, pos)) return null;
  let best: Match | null = null;
  for (const len of prep.bareLengths) {
    const sub = text.slice(pos, pos + len);
    if (sub.length !== len) continue;
    const kinds = prep.bareById.get(sub);
    if (kinds === undefined || !afterOk(text, pos + len)) continue;
    for (const kind of kinds) best = better(best, { kind, id: sub, raw: sub, prefixed: false });
  }
  for (const pk of prep.prefixKinds) {
    pk.prefixRe.lastIndex = pos;
    const pm = pk.prefixRe.exec(text);
    if (pm === null || pm.index !== pos) continue;
    const idStart = pos + pm[0].length;
    for (const len of pk.lengths) {
      const sub = text.slice(idStart, idStart + len);
      if (sub.length !== len || !pk.byId.has(sub) || !afterOk(text, idStart + len)) continue;
      best = better(best, { kind: pk.kind, id: sub, raw: pm[0] + sub, prefixed: true });
    }
  }
  return best;
}

export function scanIdRefs(text: string, candidates: readonly IdCandidate[]): IdScanToken[] {
  const prepared = prepareCandidates(candidates);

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
