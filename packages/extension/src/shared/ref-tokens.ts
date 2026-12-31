import {
  type Finding,
  hunkIdTokenRe,
  hunkLabel,
  type IdCandidate,
  type IdKind,
  layerLabel,
  type ParsedHunk,
  type SemanticMove,
  scanIdRefs,
  splitCodeSpans,
} from "@open-changestack/schema";
import { hunkContains } from "./hydrate.ts";

export type RefToken =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "ref"; label: string; layerId: string; hunkId: string | null };

export interface Resolution {
  label: string;
  layerId: string | null;
  hunkId: string | null;
}

export interface RefIndex {
  candidates: IdCandidate[];
  resolve(kind: IdKind, id: string): Resolution | null;
}

export interface RefModelHunk {
  hunkId: string;
  file: string;
  hunk: ParsedHunk | null;
}

export interface RefModelLayer {
  id: string;
  order: number;
  title: string;
  isVirtual: boolean;
  hunks: ReadonlyArray<RefModelHunk>;
  moves: ReadonlyArray<SemanticMove>;
  findings: ReadonlyArray<Finding>;
}

export interface RefModel {
  layers: ReadonlyArray<RefModelLayer>;
  cohorts: ReadonlyArray<{ id?: string; title: string }>;
  findings?: ReadonlyArray<Finding>;
  layerOfHunk(hunkId: string): { id: string; order: number; title: string } | null;
}

const CAP_RE = /^(layer|the|moved)\b/;

export function resolveFindingTarget(
  model: RefModel,
  finding: Pick<Finding, "layer_id" | "location">,
): { layerId: string; hunkId: string | null } {
  const loc = finding.location;
  const matches = (dh: RefModelHunk): boolean =>
    dh.hunk !== null && dh.hunk.path === loc.file && hunkContains(dh.hunk, loc.side, loc.start_line);
  const declared = model.layers.find((l) => l.id === finding.layer_id);
  if (declared) {
    const dh = declared.hunks.find(matches);
    if (dh) return { layerId: finding.layer_id, hunkId: dh.hunkId };
  }
  for (const layer of model.layers) {
    const dh = layer.hunks.find(matches);
    if (dh) {
      const owner = model.layerOfHunk(dh.hunkId);
      return { layerId: owner ? owner.id : layer.id, hunkId: dh.hunkId };
    }
  }
  return { layerId: finding.layer_id, hunkId: null };
}

function cut60(s: string): string {
  return s.length > 60 ? s.slice(0, 60) : s;
}

function resolveKey(kind: IdKind, id: string): string {
  return `${kind}\u0000${id}`;
}

export function buildRefIndex(model: RefModel): RefIndex {
  const candidates: IdCandidate[] = [];
  const map = new Map<string, Resolution>();
  const seen = new Set<string>();

  const add = (kind: IdKind, id: string, res: Resolution): void => {
    const key = resolveKey(kind, id);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ kind, id });
    map.set(key, res);
  };

  const liveIds = new Set<string>();
  for (const layer of model.layers) {
    for (const dh of layer.hunks) if (dh.hunk !== null) liveIds.add(dh.hunkId);
  }

  const orderSeen = new Set<number>();
  for (const layer of model.layers) {
    for (const dh of layer.hunks) {
      const owner = model.layerOfHunk(dh.hunkId);
      const layerId = owner ? owner.id : layer.id;
      if (dh.hunk === null) {
        add("hunk", dh.hunkId, { label: dh.file, layerId, hunkId: dh.hunkId });
        continue;
      }
      const label = hunkLabel(dh.hunk.path, dh.hunk.coords);
      add("label", label, { label, layerId, hunkId: dh.hunkId });
      add("hunk", dh.hunkId, { label, layerId, hunkId: dh.hunkId });
    }
    if (!orderSeen.has(layer.order)) {
      orderSeen.add(layer.order);
      const lower = `layer ${layer.order}`;
      const upper = `Layer ${layer.order}`;
      add("label", lower, { label: lower, layerId: layer.id, hunkId: null });
      add("label", upper, { label: upper, layerId: layer.id, hunkId: null });
    }
    if (!layer.isVirtual) {
      add("layer", layer.id, { label: layerLabel(layer.order), layerId: layer.id, hunkId: null });
    }
    for (const move of layer.moves) {
      const a = move.from.start_line;
      const b = move.from.end_line;
      const label =
        a === b ? `moved block ${move.from.file} line ${a}` : `moved block ${move.from.file} lines ${a}-${b}`;
      const coveredLive = move.covered_hunk_ids.find((id) => liveIds.has(id)) ?? null;
      const owner = coveredLive ? model.layerOfHunk(coveredLive) : null;
      add("move", move.id, { label, layerId: owner ? owner.id : layer.id, hunkId: coveredLive });
    }
  }

  const findings = model.findings ?? [];
  for (const finding of findings) {
    const target = resolveFindingTarget(model, finding);
    add("finding", finding.id, {
      label: `the "${cut60(finding.title)}" finding`,
      layerId: target.layerId,
      hunkId: target.hunkId,
    });
  }

  for (const cohort of model.cohorts) {
    if (cohort.id === undefined) continue;
    add("cohort", cohort.id, { label: `the "${cut60(cohort.title)}" group`, layerId: null, hunkId: null });
  }

  return {
    candidates,
    resolve: (kind, id) => map.get(resolveKey(kind, id)) ?? null,
  };
}

function stripEmphasis(text: string): string {
  const noBold = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  return noBold.replace(/__([^_]+)__/g, (whole, inner: string) => (/\s/.test(inner) ? inner : whole));
}

function capitalize(label: string, sentenceStart: boolean): string {
  if (!sentenceStart || !CAP_RE.test(label)) return label;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function tokenizeRefs(text: string, index: RefIndex | null): RefToken[] {
  const tokens: RefToken[] = [];
  const pushText = (value: string): void => {
    if (value.length === 0) return;
    const last = tokens[tokens.length - 1];
    if (last && last.kind === "text") last.text += value;
    else tokens.push({ kind: "text", text: value });
  };

  for (const span of splitCodeSpans(text)) {
    if (span.type === "code") {
      if (index === null) {
        tokens.push({ kind: "code", text: span.value });
        continue;
      }
      const scanned = scanIdRefs(span.value, index.candidates);
      const only = scanned.length === 1 ? scanned[0] : undefined;
      if (only?.type === "id" && only.raw === span.value) {
        const res = index.resolve(only.kind, only.id);
        if (res !== null) {
          if (res.layerId === null) pushText(res.label);
          else tokens.push({ kind: "ref", label: res.label, layerId: res.layerId, hunkId: res.hunkId });
          continue;
        }
      }
      if (only?.type === "unknown-hunk" && only.raw === span.value) {
        pushText("another change");
        continue;
      }
      const replaced = span.value.replace(hunkIdTokenRe(), (m) => {
        const res = index.resolve("hunk", m);
        return res ? res.label : "another change";
      });
      tokens.push({ kind: "code", text: replaced });
      continue;
    }

    const cleaned = stripEmphasis(span.value);
    if (index === null) {
      pushText(cleaned);
      continue;
    }
    for (const tok of scanIdRefs(cleaned, index.candidates)) {
      if (tok.type === "text") {
        pushText(tok.value);
      } else if (tok.type === "unknown-hunk") {
        pushText("another change");
      } else {
        const res = index.resolve(tok.kind, tok.id);
        if (res === null || res.layerId === null) {
          pushText(capitalize(res ? res.label : tok.raw, tok.sentenceStart));
        } else {
          tokens.push({
            kind: "ref",
            label: capitalize(res.label, tok.sentenceStart),
            layerId: res.layerId,
            hunkId: res.hunkId,
          });
        }
      }
    }
  }

  return tokens;
}
