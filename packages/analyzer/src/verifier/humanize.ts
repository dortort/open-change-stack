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
import { stripQuotedCode, stripQuotedCodeJoint, truncateToLimit } from "./normalize.ts";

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
const LIST_MARKER = /^(?:[-*•+]|\d+[.)])\s+/;
const CAP_PREFIX = /^(?:layer|the|another|moved)\b/;

function stripEmphasis(text: string): string {
  return text.replace(EMPHASIS_STAR, "$1").replace(EMPHASIS_UNDERSCORE, "$1");
}

function capitalise(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1);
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

  const humanizeSegment = (text: string, phase: "A" | "B"): string => {
    const tokens = scanIdRefs(stripEmphasis(text), candidates);
    let out = "";
    for (const t of tokens) {
      if (t.type === "text") {
        out += t.value;
        continue;
      }
      let label = baseLabel(t, phase);
      const isPathLabel = t.type === "id" && t.kind === "hunk";
      const sentenceStart = t.type === "id" && t.sentenceStart;
      if (sentenceStart && !isPathLabel && CAP_PREFIX.test(label)) label = capitalise(label);
      out += label;
    }
    return out;
  };

  const humanizeField = (text: string, singleLine: boolean, phase: "A" | "B"): string => {
    let out = "";
    for (const seg of splitCodeSpans(text)) {
      out += seg.type === "text" ? humanizeSegment(seg.value, phase) : humanizeCodeSpan(seg.value, phase);
    }
    if (singleLine) out = out.replace(/\s+/g, " ").trim();
    return out;
  };

  const finalizeField = (
    original: string,
    singleLine: boolean,
    limit: number,
    key: string,
    phase: "A" | "B",
  ): string => {
    let out = humanizeField(original, singleLine, phase);
    out = truncateToLimit(out, limit).value;
    out = stripQuotedCode(out, quoteLines).value;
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

  let summaryH = truncateToLimit(humanizeField(originalSummary, true, "B"), PROSE_LIMITS.summary).value;
  const seenPoints = new Set<string>();
  let pointsH: string[] = [];
  for (const point of originalKeyPoints) {
    let p = humanizeField(point, true, "B").replace(LIST_MARKER, "");
    p = truncateToLimit(p, PROSE_LIMITS.keyPoint).value;
    if (p === "" || seenPoints.has(p)) continue;
    seenPoints.add(p);
    pointsH.push(p);
  }
  const guard = stripQuotedCodeJoint([summaryH, ...pointsH], quoteLines);
  summaryH = guard.values[0] as string;
  pointsH = guard.values.slice(1).filter((p) => p !== "");

  if (summaryH !== originalSummary) report.humanizedFields.push("overview.summary");
  if (JSON.stringify(pointsH) !== JSON.stringify(originalKeyPoints)) report.humanizedFields.push("overview.key_points");

  const bullets = (points: string[]): string => points.map((p) => `\n• ${p}`).join("");

  let narrative: string;
  if (summaryH !== "") {
    narrative = summaryH + bullets(pointsH);
  } else {
    let base = humanizeField(originalNarrative, false, "B");
    if (base === "") base = artifact.overview.headline;
    const g2 = stripQuotedCodeJoint([base, ...pointsH], quoteLines);
    base = g2.values[0] as string;
    const pts2 = g2.values.slice(1).filter((p) => p !== "");
    narrative = base + bullets(pts2);
  }
  narrative = truncateToLimit(narrative, STRING_LIMITS["overview.narrative"]).value;
  artifact.overview.narrative = narrative;
  if (narrative !== originalNarrative) report.humanizedFields.push("overview.narrative");

  if (summaryH !== "") artifact.overview.summary = summaryH;
  else delete artifact.overview.summary;
  if (pointsH.length > 0) artifact.overview.key_points = pointsH;
  else delete artifact.overview.key_points;
}
