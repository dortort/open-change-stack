import type {
  ChangeStackArtifactV1,
  IdCandidate,
  IdKind,
  IdScanToken,
  ParsedHunk,
  SemanticMove,
  VerifierReport,
} from "@open-changestack/schema";
import {
  hunkIdTokenRe,
  hunkLabel,
  layerLabel,
  STRING_LIMITS,
  scanIdRefs,
  splitCodeSpans,
} from "@open-changestack/schema";
import { MAX_LIST_ITEM_CHARS, PROSE_LIMITS } from "../constants.ts";
import { type ProtectRange, stripQuotedCode, stripQuotedCodeJoint, truncateToLimit } from "./normalize.ts";

export interface HumanizeContext {
  manifest: ReadonlyMap<string, ParsedHunk>;
  moves: readonly SemanticMove[];
  layerIdRemap: Map<string, string>;
  findingIdRemap: Map<string, string>;
  cohortIdRemap: Map<string, string>;
  finalLayerOrderById: Map<string, number>;
  finalFindingIds: Set<string>;
  finalCohortIds: Set<string>;
  quoteLines: ReadonlySet<string>;
  report: VerifierReport;
}

const EMPHASIS_STAR = /\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/g;
const EMPHASIS_UNDERSCORE = /__(?=\S)([^_\n]*\s[^_\n]*?)(?<=\S)__/g;
const LIST_MARKER = /^\s*(?:[-*•+]|\d+[.)])\s+/;
const CAP_PREFIX = /^(?:layer|the|another|moved)\b/;
const MARKER = "[quoted code removed]";
const PH = "\uE000";
const PLACEHOLDER_RE = /\uE000(\d+)\uE000/g;

interface Part {
  verbatim: boolean;
  text: string;
}

interface Guardable {
  text: string;
  verbatims: string[];
}

function stripEmphasis(text: string): string {
  return text.replace(EMPHASIS_STAR, "$1").replace(EMPHASIS_UNDERSCORE, "$1");
}

function capitalise(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function partsToGuardable(parts: Part[]): Guardable {
  const verbatims: string[] = [];
  let text = "";
  for (const p of parts) {
    if (p.verbatim) {
      text += `${PH}${verbatims.length}${PH}`;
      verbatims.push(p.text);
    } else {
      text += p.text;
    }
  }
  return { text, verbatims };
}

function restore(text: string, verbatims: string[]): string {
  return text.replace(PLACEHOLDER_RE, (_, n) => verbatims[Number(n)] ?? "");
}

function restoreWithRanges(text: string, verbatims: string[]): { text: string; ranges: ProtectRange[] } {
  const ranges: ProtectRange[] = [];
  let out = "";
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    const idx = m.index as number;
    out += text.slice(last, idx);
    const v = verbatims[Number(m[1])] ?? "";
    const start = out.length;
    out += v;
    ranges.push([start, out.length]);
    last = idx + m[0].length;
  }
  out += text.slice(last);
  return { text: out, ranges };
}

function collapseProse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

export function truncateKeepingMarker(text: string, limit: number, protect: readonly ProtectRange[] = []): string {
  if (text.length <= limit) return text;
  const idx = text.lastIndexOf(MARKER);
  if (idx === -1) return truncateToLimit(text, limit, protect).value;
  const body = text.slice(0, idx).replace(/\s+$/, "");
  const suffix = ` ${MARKER}`;
  if (suffix.length >= limit) return truncateToLimit(MARKER, limit).value;
  return `${truncateToLimit(body, limit - suffix.length, protect).value}${suffix}`;
}

function appendMarker(text: string, limit: number): string {
  return truncateKeepingMarker(text === "" ? MARKER : `${text} ${MARKER}`, limit);
}

export function humanizeArtifact(artifact: ChangeStackArtifactV1, ctx: HumanizeContext): void {
  const { manifest, moves, layerIdRemap, findingIdRemap, cohortIdRemap, finalLayerOrderById, quoteLines, report } = ctx;

  const moveLabelMap = new Map<string, string>();
  for (const m of moves) {
    moveLabelMap.set(m.id, `moved block ${m.from.file} lines ${m.from.start_line}-${m.from.end_line}`);
  }

  const layerLabelMap = new Map<string, string>();
  for (const [orig, final] of layerIdRemap) {
    layerLabelMap.set(
      orig,
      finalLayerOrderById.has(final) ? layerLabel(finalLayerOrderById.get(final) as number) : "another layer",
    );
  }
  for (const [id, order] of finalLayerOrderById) {
    if (!layerLabelMap.has(id)) layerLabelMap.set(id, layerLabel(order));
  }

  // Candidate list (fixed across phases).
  const candidates: IdCandidate[] = [];
  const seen = new Set<string>();
  const addCand = (kind: IdKind, id: string): void => {
    const key = `${kind}\u0000${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ kind, id });
  };
  for (const id of manifest.keys()) addCand("hunk", id);
  for (const m of moves) addCand("move", m.id);
  for (const orig of layerIdRemap.keys()) addCand("layer", orig);
  for (const id of finalLayerOrderById.keys()) addCand("layer", id);
  for (const orig of findingIdRemap.keys()) addCand("finding", orig);
  for (const id of ctx.finalFindingIds) addCand("finding", id);
  for (const orig of cohortIdRemap.keys()) addCand("cohort", orig);
  for (const id of ctx.finalCohortIds) addCand("cohort", id);

  const findingLabelMap = new Map<string, string>();
  const cohortLabelMap = new Map<string, string>();

  const baseLabel = (t: IdScanToken, phase: "A" | "B"): string => {
    if (t.type === "unknown-hunk") return "another change";
    if (t.type === "text") return t.value;
    switch (t.kind) {
      case "hunk": {
        const h = manifest.get(t.id);
        return h ? hunkLabel(h.path, h.coords) : "another change";
      }
      case "move":
        return moveLabelMap.get(t.id) ?? "another change";
      case "layer":
        return layerLabelMap.get(t.id) ?? "another layer";
      case "finding":
        return phase === "A" ? "another finding" : (findingLabelMap.get(t.id) ?? "another finding");
      case "cohort":
        return phase === "A" ? "another group" : (cohortLabelMap.get(t.id) ?? "another group");
      default:
        return t.id;
    }
  };

  const hunkOrChange = (id: string): string => {
    const h = manifest.get(id);
    return h ? hunkLabel(h.path, h.coords) : "another change";
  };

  const humanizeCodeSpan = (value: string, phase: "A" | "B"): string => {
    const tokens = scanIdRefs(value, candidates);
    if (tokens.length === 1) {
      const t = tokens[0] as IdScanToken;
      if (t.type === "id" && t.raw === value) return baseLabel(t, phase);
      if (t.type === "unknown-hunk" && t.raw === value) return "another change";
    }
    const replaced = value.replace(hunkIdTokenRe(), (m) => hunkOrChange(m));
    return `\`${replaced}\``;
  };

  const humanizeParts = (text: string, phase: "A" | "B"): Part[] => {
    const parts: Part[] = [];
    for (const seg of splitCodeSpans(text)) {
      if (seg.type !== "text") {
        parts.push({ verbatim: true, text: humanizeCodeSpan(seg.value, phase) });
        continue;
      }
      for (const t of scanIdRefs(stripEmphasis(seg.value), candidates)) {
        if (t.type === "text") {
          parts.push({ verbatim: false, text: t.value });
          continue;
        }
        let label = baseLabel(t, phase);
        const isPathLabel = t.type === "id" && t.kind === "hunk";
        const sentenceStart = t.type === "id" && t.sentenceStart;
        if (sentenceStart && !isPathLabel && CAP_PREFIX.test(label)) label = capitalise(label);
        parts.push({ verbatim: true, text: label });
      }
    }
    return parts;
  };

  // Guard (line-preserved) -> collapse prose (single line) -> restore verbatim -> truncate (marker-safe).
  const renderWithRanges = (
    g: Guardable,
    singleLine: boolean,
    limit: number,
    withMarker = false,
  ): { value: string; ranges: ProtectRange[] } => {
    const collapsed = singleLine ? collapseProse(g.text) : g.text;
    const restored = restoreWithRanges(collapsed, g.verbatims);
    const text = withMarker ? (restored.text === "" ? MARKER : `${restored.text} ${MARKER}`) : restored.text;
    const value = truncateKeepingMarker(text, limit, restored.ranges);
    const keep = commonPrefixLen(value, text);
    return { value, ranges: restored.ranges.filter(([, e]) => e <= keep) };
  };

  const renderGuardable = (g: Guardable, singleLine: boolean, limit: number): string =>
    renderWithRanges(g, singleLine, limit).value;

  const finalizeField = (
    original: string,
    singleLine: boolean,
    limit: number,
    key: string,
    phase: "A" | "B",
  ): string => {
    const g = partsToGuardable(humanizeParts(original, phase));
    g.text = stripQuotedCode(g.text, quoteLines).value;
    const out = renderGuardable(g, singleLine, limit);
    if (out !== original) report.humanizedFields.push(key);
    return out;
  };

  // ---- Phase A: finding and cohort titles ----
  artifact.findings.forEach((f, i) => {
    f.title = finalizeField(f.title, true, STRING_LIMITS["findings[].title"], `findings[${i}].title`, "A");
  });
  artifact.cohorts.forEach((c, i) => {
    c.title = finalizeField(c.title, true, STRING_LIMITS["cohorts[].title"], `cohorts[${i}].title`, "A");
  });

  const findingTitleByFinal = new Map<string, string>();
  for (const f of artifact.findings) findingTitleByFinal.set(f.id, f.title);
  const cohortTitleByFinal = new Map<string, string>();
  for (const c of artifact.cohorts) cohortTitleByFinal.set(c.id, c.title);

  const findingTextFor = (final: string): string =>
    ctx.finalFindingIds.has(final)
      ? `the "${truncateToLimit(findingTitleByFinal.get(final) ?? "", PROSE_LIMITS.refTitle).value}" finding`
      : "another finding";
  const cohortTextFor = (final: string): string =>
    ctx.finalCohortIds.has(final)
      ? `the "${truncateToLimit(cohortTitleByFinal.get(final) ?? "", PROSE_LIMITS.refTitle).value}" group`
      : "another group";

  for (const [orig, final] of findingIdRemap) findingLabelMap.set(orig, findingTextFor(final));
  for (const id of ctx.finalFindingIds) if (!findingLabelMap.has(id)) findingLabelMap.set(id, findingTextFor(id));
  for (const [orig, final] of cohortIdRemap) cohortLabelMap.set(orig, cohortTextFor(final));
  for (const id of ctx.finalCohortIds) if (!cohortLabelMap.has(id)) cohortLabelMap.set(id, cohortTextFor(id));

  // ---- Phase B: all other fields ----
  artifact.overview.headline = finalizeField(
    artifact.overview.headline,
    true,
    STRING_LIMITS["overview.headline"],
    "overview.headline",
    "B",
  );
  artifact.overview.blast_radius.breaking_risks = artifact.overview.blast_radius.breaking_risks.map((r, i) =>
    finalizeField(r, true, MAX_LIST_ITEM_CHARS, `overview.breaking_risks[${i}]`, "B"),
  );
  artifact.cohorts.forEach((c, i) => {
    c.intent = finalizeField(c.intent, false, STRING_LIMITS["cohorts[].intent"], `cohorts[${i}].intent`, "B");
  });
  artifact.layers.forEach((layer, i) => {
    layer.title = finalizeField(layer.title, true, PROSE_LIMITS.layerTitle, `layers[${i}].title`, "B");
    layer.rationale = finalizeField(
      layer.rationale,
      false,
      STRING_LIMITS["layers[].rationale"],
      `layers[${i}].rationale`,
      "B",
    );
    if (layer.diagram !== null) {
      layer.diagram.title = finalizeField(
        layer.diagram.title,
        true,
        PROSE_LIMITS.diagramTitle,
        `layers[${i}].diagram.title`,
        "B",
      );
    }
    layer.hunks.forEach((ref, j) => {
      if (ref.note !== undefined) {
        ref.note = finalizeField(ref.note, true, PROSE_LIMITS.note, `layers[${i}].hunks[${j}].note`, "B");
      }
    });
  });
  artifact.findings.forEach((f, i) => {
    f.explanation = finalizeField(f.explanation, false, PROSE_LIMITS.explanation, `findings[${i}].explanation`, "B");
  });

  // ---- Summary, key points, narrative ----
  const originalSummary = artifact.overview.summary ?? "";
  const originalKeyPoints = artifact.overview.key_points ?? [];
  const originalNarrative = artifact.overview.narrative;

  const summaryG = partsToGuardable(humanizeParts(originalSummary, "B"));
  const pointGs = originalKeyPoints.map((point) => {
    const g = partsToGuardable(humanizeParts(point, "B"));
    g.text = g.text.replace(LIST_MARKER, "");
    return g;
  });
  const summaryIsEmpty = collapseProse(restore(summaryG.text, summaryG.verbatims)) === "";

  type Rendered = { value: string; ranges: ProtectRange[] };
  const finalizePoints = (gs: Guardable[]): Rendered[] => {
    const seenPoints = new Set<string>();
    const out: Rendered[] = [];
    for (const g of gs) {
      const r = renderWithRanges(g, true, PROSE_LIMITS.keyPoint);
      if (r.value === "" || seenPoints.has(r.value)) continue;
      seenPoints.add(r.value);
      out.push(r);
    }
    return out;
  };
  const composeNarrative = (base: Rendered, pts: Rendered[]): { text: string; ranges: ProtectRange[] } => {
    let text = base.value;
    const ranges: ProtectRange[] = [...base.ranges];
    for (const p of pts) {
      const off = text.length + 3;
      text += `\n• ${p.value}`;
      for (const [s, e] of p.ranges) ranges.push([s + off, e + off]);
    }
    return { text, ranges };
  };

  let summaryH: string;
  let pointsH: string[];
  let narrative: string;

  if (!summaryIsEmpty) {
    const joint = stripQuotedCodeJoint([summaryG.text, ...pointGs.map((g) => g.text)], quoteLines);
    summaryG.text = joint.values[0] as string;
    pointGs.forEach((g, i) => {
      g.text = joint.values[i + 1] as string;
    });
    const sum = renderWithRanges(summaryG, true, PROSE_LIMITS.summary, joint.removed);
    summaryH = sum.value;
    const pts = finalizePoints(pointGs);
    pointsH = pts.map((p) => p.value);
    const composed = composeNarrative(sum, pts);
    narrative = truncateKeepingMarker(composed.text, STRING_LIMITS["overview.narrative"], composed.ranges);
  } else {
    let baseG = partsToGuardable(humanizeParts(originalNarrative, "B"));
    if (collapseProse(restore(baseG.text, baseG.verbatims)) === "") {
      baseG = partsToGuardable([{ verbatim: false, text: artifact.overview.headline }]);
    }
    const joint = stripQuotedCodeJoint([baseG.text, ...pointGs.map((g) => g.text)], quoteLines);
    baseG.text = joint.values[0] as string;
    pointGs.forEach((g, i) => {
      g.text = joint.values[i + 1] as string;
    });
    const base = renderWithRanges(baseG, false, STRING_LIMITS["overview.narrative"]);
    const pts = finalizePoints(pointGs);
    pointsH = pts.map((p) => p.value);
    summaryH = joint.removed ? appendMarker("", PROSE_LIMITS.summary) : "";
    const composed = composeNarrative(base, pts);
    narrative = truncateKeepingMarker(composed.text, STRING_LIMITS["overview.narrative"], composed.ranges);
  }

  if (summaryH !== originalSummary) report.humanizedFields.push("overview.summary");
  if (JSON.stringify(pointsH) !== JSON.stringify(originalKeyPoints)) report.humanizedFields.push("overview.key_points");
  if (narrative !== originalNarrative) report.humanizedFields.push("overview.narrative");

  artifact.overview.narrative = narrative;
  if (summaryH !== "") artifact.overview.summary = summaryH;
  else delete artifact.overview.summary;
  if (pointsH.length > 0) artifact.overview.key_points = pointsH;
  else delete artifact.overview.key_points;
}
