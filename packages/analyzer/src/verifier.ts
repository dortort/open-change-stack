import {
  type ChangeStackArtifactV1,
  ChangeStackArtifactV1Schema,
  type Cohort,
  type Diagram,
  FALLBACK_LAYER_ID,
  FALLBACK_LAYER_RATIONALE,
  FALLBACK_LAYER_TITLE,
  type Finding,
  HUNK_ID_RE,
  type HunkComplexity,
  type Layer,
  type LayerHunkRef,
  OTHER_COHORT_ID,
  OTHER_COHORT_INTENT,
  OTHER_COHORT_TITLE,
  type ParsedDiff,
  type ParsedHunk,
  RESERVED_COHORT_IDS,
  RESERVED_LAYER_IDS,
  STRING_LIMITS,
  type VerifierReport,
} from "@open-changestack/schema";
import {
  MAX_LIST_ITEM_CHARS,
  MAX_LIST_ITEMS,
  MAX_SUGGESTION_CHARS,
  MAX_SUGGESTION_LINES,
  PROSE_LIMITS,
  QUOTE_MIN_LINE_CHARS,
} from "./constants.ts";
import type { HunkSummary } from "./llm/synthesizer.ts";
import type { MergedCandidate } from "./merge.ts";
import { AnalyzerError } from "./types.ts";
import { anchorFinding, focusRange } from "./verifier/anchors.ts";
import { calibrate } from "./verifier/calibrate.ts";
import { humanizeArtifact } from "./verifier/humanize.ts";
import type { MermaidEvaluator } from "./verifier/mermaid.ts";
import { capList, stripQuotedCode, stripQuotedCodeJoint, truncateToLimit } from "./verifier/normalize.ts";

export type { MermaidEvaluator } from "./verifier/mermaid.ts";
export { createMermaidEvaluator } from "./verifier/mermaid.ts";

export interface VerifyContext {
  diff: ParsedDiff;
  mermaid: MermaidEvaluator;
}

type Risk = "low" | "medium" | "high";

interface WDiagram {
  type: Diagram["type"];
  title: string;
  mermaid: string;
  pairs: Array<{ node: string; hunk_ids: string[] }>;
  nodeLinks: Record<string, string[]>;
}

interface WLayer {
  id: string;
  cohortId: string;
  order: number;
  origIndex: number;
  title: string;
  rationale: string;
  risk: Risk;
  isFallback: boolean;
  rawDependsOn: string[];
  diagram: WDiagram | null;
  hunks: LayerHunkRef[];
  kind: "llm" | "fallback" | "generated";
}

interface WCohort {
  id: string;
  order: number;
  origIndex: number;
  title: string;
  intent: string;
}

interface WFinding {
  id: string;
  severity: Finding["severity"];
  category: Finding["category"];
  title: string;
  explanation: string;
  explanationFull: string;
  file: string;
  start: number;
  end: number;
  side: "LEFT" | "RIGHT";
  layerId: string;
  suggestion: string | null;
  origIndex: number;
}

function emptyReport(): VerifierReport {
  return {
    purgedHunkIds: [],
    droppedLayerIds: [],
    repointedFindingIds: [],
    droppedFindingIds: [],
    clampedFindingIds: [],
    nulledDiagramLayerIds: [],
    fallbackHunkIds: [],
    renamedIds: [],
    truncatedFields: [],
    droppedSuggestionIds: [],
    quotedCodeRemovedFields: [],
    refutedFindingIds: [],
    staleClaimFindingIds: [],
    humanizedFields: [],
    droppedDependsOn: [],
    backfilledNoteHunkIds: [],
  };
}

function uniqueId(desired: string, used: Set<string>): string {
  if (!used.has(desired)) {
    used.add(desired);
    return desired;
  }
  let n = 2;
  while (used.has(`${desired}-${n}`)) n += 1;
  const id = `${desired}-${n}`;
  used.add(id);
  return id;
}

function buildQuoteLines(diff: ParsedDiff): Set<string> {
  const lines = new Set<string>();
  for (const hunk of diff.manifest.values()) {
    for (const line of hunk.lines) {
      const trimmed = line.content.trim();
      if (trimmed.length >= QUOTE_MIN_LINE_CHARS) lines.add(trimmed);
    }
  }
  return lines;
}

const LAYER_MERGE_TRIGGER = 10;
const LAYER_MERGE_TARGET = 7;
const RISK_RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2 };

function noteIsBlank(note: string | undefined): boolean {
  return note === undefined || note.trim() === "";
}

function pickMergedDiagram(
  a: WDiagram | null,
  b: WDiagram | null,
  valid: ReadonlyMap<WDiagram, boolean>,
): WDiagram | null {
  if (a === null) return b;
  if (b === null) return a;
  if (valid.get(a) === true) return a;
  if (valid.get(b) === true) return b;
  return a;
}

function mergeLayerPair(into: WLayer, from: WLayer, diagramValid: ReadonlyMap<WDiagram, boolean>): void {
  if (RISK_RANK[from.risk] > RISK_RANK[into.risk]) into.risk = from.risk;
  into.diagram = pickMergedDiagram(into.diagram, from.diagram, diagramValid);
  const byId = new Map(into.hunks.map((h) => [h.hunk_id, h]));
  for (const ref of from.hunks) {
    const kept = byId.get(ref.hunk_id);
    if (kept === undefined) {
      byId.set(ref.hunk_id, ref);
      into.hunks.push(ref);
      continue;
    }
    if (noteIsBlank(kept.note) && !noteIsBlank(ref.note)) kept.note = ref.note;
    if (kept.complexity === undefined && ref.complexity !== undefined) kept.complexity = ref.complexity;
    if (kept.focus_lines === undefined && ref.focus_lines !== undefined) kept.focus_lines = ref.focus_lines;
  }
  for (const d of from.rawDependsOn) if (!into.rawDependsOn.includes(d)) into.rawDependsOn.push(d);
}

function capLayerCount(
  layers: WLayer[],
  target: number,
  cohortOrder: Map<string, number>,
  report: VerifierReport,
  diagramValid: ReadonlyMap<WDiagram, boolean>,
): Map<string, string> {
  const mergedInto = new Map<string, string>();
  const rankOf = (c: string): number => cohortOrder.get(c) ?? Number.POSITIVE_INFINITY;
  const cmp = (a: WLayer, b: WLayer): number => {
    if (rankOf(a.cohortId) !== rankOf(b.cohortId)) return rankOf(a.cohortId) - rankOf(b.cohortId);
    if (a.order !== b.order) return a.order - b.order;
    return a.origIndex - b.origIndex;
  };
  while (layers.length > target) {
    layers.sort(cmp);
    let best: { i: number; hi: number; sum: number } | null = null;
    for (let i = 0; i < layers.length - 1; i++) {
      const a = layers[i] as WLayer;
      const b = layers[i + 1] as WLayer;
      if (a.cohortId !== b.cohortId) continue;
      const hi = Math.max(RISK_RANK[a.risk], RISK_RANK[b.risk]);
      const sum = RISK_RANK[a.risk] + RISK_RANK[b.risk];
      if (best === null || hi < best.hi || (hi === best.hi && sum < best.sum)) best = { i, hi, sum };
    }
    if (best === null) break;
    const into = layers[best.i] as WLayer;
    const from = layers[best.i + 1] as WLayer;
    mergeLayerPair(into, from, diagramValid);
    mergedInto.set(from.id, into.id);
    report.droppedLayerIds.push(from.id);
    layers.splice(best.i + 1, 1);
  }
  return mergedInto;
}

export async function verifyArtifact(
  candidate: MergedCandidate,
  ctx: VerifyContext,
): Promise<{ artifact: ChangeStackArtifactV1; report: VerifierReport }> {
  const report = emptyReport();
  const llm = candidate.llm;
  const manifest = ctx.diff.manifest;
  const generatedIds = new Set<string>();
  const hunksByFile = new Map<string, ParsedHunk[]>();
  for (const hunk of manifest.values()) {
    if (hunk.isGenerated) generatedIds.add(hunk.id);
    const list = hunksByFile.get(hunk.path) ?? [];
    list.push(hunk);
    hunksByFile.set(hunk.path, list);
  }
  const quoteLines = buildQuoteLines(ctx.diff);

  const summaryByHunk = new Map<string, HunkSummary>();
  for (const s of candidate.hunkSummaries) if (!summaryByHunk.has(s.hunk_id)) summaryByHunk.set(s.hunk_id, s);

  const truncate = (field: string, value: string, max: number): string => {
    const r = truncateToLimit(value, max);
    if (r.truncated) report.truncatedFields.push(field);
    return r.value;
  };
  const dequote = (field: string, value: string): string => {
    const r = stripQuotedCode(value, quoteLines);
    if (r.removed) report.quotedCodeRemovedFields.push(field);
    return r.value;
  };
  const backfillRef = (ref: LayerHunkRef): void => {
    const s = summaryByHunk.get(ref.hunk_id);
    if (s === undefined) return;
    let did = false;
    if ((ref.note === undefined || ref.note === "") && s.summary !== "") {
      ref.note = truncateToLimit(stripQuotedCode(s.summary, quoteLines).value, PROSE_LIMITS.note).value;
      did = true;
    }
    if (ref.complexity === undefined && s.complexity !== null) {
      ref.complexity = s.complexity;
      did = true;
    }
    if (did && !report.backfilledNoteHunkIds.includes(ref.hunk_id)) report.backfilledNoteHunkIds.push(ref.hunk_id);
  };

  // ---- Step 1: sanitize ----
  const cappedPoints = capList(llm.overview.key_points ?? [], PROSE_LIMITS.keyPointsMax, PROSE_LIMITS.keyPoint, true);
  if (cappedPoints.capped) report.truncatedFields.push("overview.key_points");
  const jointQuote = stripQuotedCodeJoint([llm.overview.summary ?? "", ...cappedPoints.value], quoteLines);
  let summaryVal = jointQuote.values[0] as string;
  const pointsVal = jointQuote.values.slice(1).filter((p) => p !== "");
  if (jointQuote.removed) {
    summaryVal = summaryVal === "" ? "[quoted code removed]" : `${summaryVal} [quoted code removed]`;
  }
  summaryVal = truncate("overview.summary", summaryVal, PROSE_LIMITS.summary);

  const overview = {
    headline: truncate("overview.headline", llm.overview.headline, STRING_LIMITS["overview.headline"]),
    narrative: truncate(
      "overview.narrative",
      dequote("overview.narrative", llm.overview.narrative ?? ""),
      STRING_LIMITS["overview.narrative"],
    ),
    summary: summaryVal,
    key_points: pointsVal,
    risk_level: llm.overview.risk_level,
    affected_modules: (() => {
      const r = capList(llm.overview.affected_modules, MAX_LIST_ITEMS, MAX_LIST_ITEM_CHARS);
      if (r.capped) report.truncatedFields.push("overview.affected_modules");
      return r.value;
    })(),
    breaking_risks: (() => {
      const r = capList(llm.overview.breaking_risks, MAX_LIST_ITEMS, MAX_LIST_ITEM_CHARS, true);
      if (r.capped) report.truncatedFields.push("overview.breaking_risks");
      return r.value;
    })(),
  };

  const wCohorts: WCohort[] = llm.cohorts.map((c, i) => ({
    id: c.id,
    order: c.order,
    origIndex: i,
    title: truncate("cohorts[].title", c.title, STRING_LIMITS["cohorts[].title"]),
    intent: truncate("cohorts[].intent", dequote("cohorts[].intent", c.intent), STRING_LIMITS["cohorts[].intent"]),
  }));

  const wLayers: WLayer[] = llm.layers.map((layer, i) => {
    const diagram: WDiagram | null =
      layer.diagram === null
        ? null
        : {
            type: layer.diagram.type,
            title: truncate(
              "layers[].diagram.title",
              dequote("layers[].diagram.title", layer.diagram.title),
              PROSE_LIMITS.diagramTitle,
            ),
            mermaid: layer.diagram.mermaid,
            pairs: layer.diagram.node_links,
            nodeLinks: {},
          };
    const hunks: LayerHunkRef[] = layer.hunks.map((h) => {
      const ref: LayerHunkRef = { hunk_id: h.hunk_id, file: "" };
      if (h.note !== null && h.note !== undefined) {
        ref.note = truncate("layers[].hunks[].note", dequote("layers[].hunks[].note", h.note), PROSE_LIMITS.note);
      }
      const complexity = (h as { complexity?: HunkComplexity | null }).complexity;
      if (complexity !== null && complexity !== undefined) ref.complexity = complexity;
      if (h.focus_lines !== null) {
        const focus = h.focus_lines.filter((n) => Number.isInteger(n) && n >= 1);
        if (focus.length > 0) ref.focus_lines = focus;
      }
      backfillRef(ref);
      return ref;
    });
    return {
      id: layer.id,
      cohortId: layer.cohort_id,
      order: layer.order,
      origIndex: i,
      title: truncate("layers[].title", layer.title, PROSE_LIMITS.layerTitle),
      rationale: truncate(
        "layers[].rationale",
        dequote("layers[].rationale", layer.rationale),
        STRING_LIMITS["layers[].rationale"],
      ),
      risk: layer.risk,
      isFallback: false,
      rawDependsOn: (layer.depends_on ?? []).filter((s) => s !== ""),
      diagram,
      hunks,
      kind: "llm",
    };
  });

  const wFindings: WFinding[] = llm.findings.map((f, i) => {
    let suggestion = f.suggestion_code;
    if (
      suggestion !== null &&
      (suggestion.length > MAX_SUGGESTION_CHARS || suggestion.split("\n").length > MAX_SUGGESTION_LINES)
    ) {
      report.droppedSuggestionIds.push(f.id);
      suggestion = null;
    }
    const explanationFull = dequote("findings[].explanation", f.explanation);
    let start = Math.trunc(f.location.start_line);
    let end = Math.trunc(f.location.end_line);
    if (!Number.isFinite(start) || start < 1) start = 1;
    if (!Number.isFinite(end) || end < 1) end = 1;
    if (start > end) [start, end] = [end, start];
    if (start !== f.location.start_line || end !== f.location.end_line) report.clampedFindingIds.push(f.id);
    return {
      id: f.id,
      severity: f.severity,
      category: f.category,
      title: truncate("findings[].title", f.title, STRING_LIMITS["findings[].title"]),
      explanation: truncate("findings[].explanation", explanationFull, PROSE_LIMITS.explanation),
      explanationFull,
      file: f.location.file,
      start,
      end,
      side: f.location.side,
      layerId: f.layer_id,
      suggestion,
      origIndex: i,
    };
  });

  // ---- Step 2: reserved and duplicate ids ----
  const usedCohortIds = new Set<string>();
  const cohortIdRemap = new Map<string, string>();
  for (const c of wCohorts) {
    const original = c.id;
    const desired = (RESERVED_COHORT_IDS as readonly string[]).includes(original)
      ? `cohort-llm-${c.origIndex + 1}`
      : original;
    const newId = uniqueId(desired, usedCohortIds);
    if (newId !== original) report.renamedIds.push({ from: original, to: newId });
    if (!cohortIdRemap.has(original)) cohortIdRemap.set(original, newId);
    c.id = newId;
  }

  const usedLayerIds = new Set<string>();
  const layerIdRemap = new Map<string, string>();
  for (const layer of wLayers) {
    const original = layer.id;
    const desired = (RESERVED_LAYER_IDS as readonly string[]).includes(original)
      ? `layer-llm-${layer.origIndex + 1}`
      : original;
    const newId = uniqueId(desired, usedLayerIds);
    if (newId !== original) report.renamedIds.push({ from: original, to: newId });
    if (!layerIdRemap.has(original)) layerIdRemap.set(original, newId);
    layer.id = newId;
  }

  const usedFindingIds = new Set<string>();
  const findingIdRemap = new Map<string, string>();
  for (const f of wFindings) {
    const original = f.id;
    const newId = uniqueId(original, usedFindingIds);
    if (newId !== original) report.renamedIds.push({ from: original, to: newId });
    if (!findingIdRemap.has(original)) findingIdRemap.set(original, newId);
    f.id = newId;
  }

  const cohortIdSet = new Set(wCohorts.map((c) => c.id));
  const lowestCohort = [...wCohorts].sort((a, b) =>
    a.order !== b.order ? a.order - b.order : a.origIndex - b.origIndex,
  )[0];
  let movedLayerToOther = false;
  for (const layer of wLayers) {
    const remapped = cohortIdRemap.get(layer.cohortId) ?? layer.cohortId;
    if (cohortIdSet.has(remapped)) {
      layer.cohortId = remapped;
    } else if (lowestCohort !== undefined) {
      layer.cohortId = lowestCohort.id;
    } else {
      layer.cohortId = OTHER_COHORT_ID;
      movedLayerToOther = true;
    }
  }
  for (const f of wFindings) {
    f.layerId = layerIdRemap.get(f.layerId) ?? f.layerId;
  }

  // ---- Step 3: purge hunk refs ----
  const survivingLlmLayers: WLayer[] = [];
  for (const layer of wLayers) {
    const seen = new Set<string>();
    const kept: LayerHunkRef[] = [];
    for (const ref of layer.hunks) {
      const id = ref.hunk_id;
      if (!HUNK_ID_RE.test(id) || !manifest.has(id) || generatedIds.has(id) || seen.has(id)) {
        report.purgedHunkIds.push(id);
        continue;
      }
      seen.add(id);
      const hunk = manifest.get(id) as ParsedHunk;
      ref.file = hunk.path;
      if (ref.focus_lines !== undefined) {
        const [rs, re] = focusRange(hunk);
        const focus = ref.focus_lines.filter((n) => n >= rs && n <= re).slice(0, 10);
        if (focus.length > 0) ref.focus_lines = focus;
        else delete ref.focus_lines;
      }
      kept.push(ref);
    }
    layer.hunks = kept;
    if (kept.length === 0) report.droppedLayerIds.push(layer.id);
    else survivingLlmLayers.push(layer);
  }

  // ---- Step 3a: cap excess layer count ----
  const evaluateWDiagram = async (d: WDiagram, hunks: LayerHunkRef[]): Promise<boolean> => {
    const ownHunks = new Set(hunks.map((h) => h.hunk_id));
    const links = new Map<string, string[]>();
    for (const pair of d.pairs) {
      const ids = pair.hunk_ids.filter((id) => ownHunks.has(id) && manifest.has(id));
      if (ids.length === 0) continue;
      const existing = links.get(pair.node) ?? [];
      for (const id of ids) if (!existing.includes(id)) existing.push(id);
      links.set(pair.node, existing);
    }
    return ctx.mermaid.evaluate({
      type: d.type,
      title: d.title,
      mermaid: d.mermaid,
      node_links: Object.fromEntries(links),
    });
  };

  let mergedLayerInto = new Map<string, string>();
  if (survivingLlmLayers.length > LAYER_MERGE_TRIGGER) {
    const diagramValid = new Map<WDiagram, boolean>();
    for (const layer of survivingLlmLayers) {
      if (layer.diagram !== null) diagramValid.set(layer.diagram, await evaluateWDiagram(layer.diagram, layer.hunks));
    }
    const provisionalCohortOrder = new Map<string, number>();
    const sortedCohorts = [...wCohorts].sort((a, b) =>
      a.order !== b.order ? a.order - b.order : a.origIndex - b.origIndex,
    );
    sortedCohorts.forEach((c, i) => {
      provisionalCohortOrder.set(c.id, i + 1);
    });
    mergedLayerInto = capLayerCount(
      survivingLlmLayers,
      LAYER_MERGE_TARGET,
      provisionalCohortOrder,
      report,
      diagramValid,
    );
  }
  const resolveMergedLayer = (id: string): string => {
    let cur = id;
    const seen = new Set<string>();
    while (mergedLayerInto.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = mergedLayerInto.get(cur) as string;
    }
    return cur;
  };
  if (mergedLayerInto.size > 0) {
    for (const f of wFindings) f.layerId = resolveMergedLayer(f.layerId);
    for (const [orig, final] of layerIdRemap) layerIdRemap.set(orig, resolveMergedLayer(final));
  }

  // ---- Step 4: coverage ----
  const covered = new Set<string>();
  for (const layer of survivingLlmLayers) for (const ref of layer.hunks) covered.add(ref.hunk_id);
  for (const id of generatedIds) covered.add(id);
  const missing: string[] = [];
  for (const [id] of manifest) if (!covered.has(id)) missing.push(id);

  let fallbackLayer: WLayer | null = null;
  if (missing.length > 0) {
    report.fallbackHunkIds.push(...missing);
    const fallbackHunks: LayerHunkRef[] = missing.map((id) => {
      const ref: LayerHunkRef = { hunk_id: id, file: (manifest.get(id) as ParsedHunk).path };
      backfillRef(ref);
      return ref;
    });
    fallbackLayer = {
      id: FALLBACK_LAYER_ID,
      cohortId: OTHER_COHORT_ID,
      order: 0,
      origIndex: 0,
      title: FALLBACK_LAYER_TITLE,
      rationale: FALLBACK_LAYER_RATIONALE,
      risk: "low",
      isFallback: true,
      rawDependsOn: [],
      diagram: null,
      hunks: fallbackHunks,
      kind: "fallback",
    };
  }

  // ---- Step 5: re-point findings ----
  const existingLayerIds = new Set(survivingLlmLayers.map((l) => l.id));
  if (fallbackLayer !== null) existingLayerIds.add(fallbackLayer.id);
  if (candidate.deterministic.generated !== null) existingLayerIds.add(candidate.deterministic.generated.id);
  const findingsAfterRepoint: WFinding[] = [];
  for (const f of wFindings) {
    if (existingLayerIds.has(f.layerId)) {
      findingsAfterRepoint.push(f);
      continue;
    }
    if (fallbackLayer !== null) {
      f.layerId = fallbackLayer.id;
      report.repointedFindingIds.push(f.id);
      findingsAfterRepoint.push(f);
    } else {
      report.droppedFindingIds.push(f.id);
    }
  }

  // ---- Step 5a: calibrate findings ----
  const calib = calibrate(
    findingsAfterRepoint.map((f) => ({
      id: f.id,
      title: f.title,
      explanationFull: f.explanationFull,
      file: f.file,
    })),
  );
  report.refutedFindingIds.push(...calib.refutedIds);
  report.staleClaimFindingIds.push(...calib.staleIds);
  const findingsAfterCalibrate = findingsAfterRepoint.filter((f) => calib.kept.has(f.id));

  // ---- Step 6: node_links ----
  for (const layer of survivingLlmLayers) {
    if (layer.diagram === null) continue;
    const ownHunks = new Set(layer.hunks.map((h) => h.hunk_id));
    const links = new Map<string, string[]>();
    for (const pair of layer.diagram.pairs) {
      const ids = pair.hunk_ids.filter((id) => ownHunks.has(id) && manifest.has(id));
      if (ids.length === 0) continue;
      const existing = links.get(pair.node) ?? [];
      for (const id of ids) if (!existing.includes(id)) existing.push(id);
      links.set(pair.node, existing);
    }
    layer.diagram.nodeLinks = Object.fromEntries(links);
  }

  // ---- Step 7: anchors ----
  const findingsAfterAnchor: WFinding[] = [];
  for (const f of findingsAfterCalibrate) {
    const fileHunks = hunksByFile.get(f.file) ?? [];
    const anchored = anchorFinding(fileHunks, f.side, f.start, f.end);
    if (anchored === null) {
      report.droppedFindingIds.push(f.id);
      continue;
    }
    if (anchored.start !== f.start || anchored.end !== f.end) {
      f.start = anchored.start;
      f.end = anchored.end;
      if (!report.clampedFindingIds.includes(f.id)) report.clampedFindingIds.push(f.id);
    }
    if (f.side === "LEFT" && f.suggestion !== null) {
      report.droppedSuggestionIds.push(f.id);
      f.suggestion = null;
    }
    findingsAfterAnchor.push(f);
  }

  // ---- Step 8: mermaid ----
  for (const layer of survivingLlmLayers) {
    if (layer.diagram === null) continue;
    const keep = await ctx.mermaid.evaluate({
      type: layer.diagram.type,
      title: layer.diagram.title,
      mermaid: layer.diagram.mermaid,
      node_links: layer.diagram.nodeLinks,
    });
    if (!keep) {
      layer.diagram = null;
      report.nulledDiagramLayerIds.push(layer.id);
    }
  }

  // ---- Step 10: order ----
  const cohortLayerCounts = new Map<string, number>();
  for (const layer of survivingLlmLayers) {
    cohortLayerCounts.set(layer.cohortId, (cohortLayerCounts.get(layer.cohortId) ?? 0) + 1);
  }
  const survivingCohorts = wCohorts
    .filter((c) => (cohortLayerCounts.get(c.id) ?? 0) > 0)
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.origIndex - b.origIndex));
  const cohortOrderById = new Map<string, number>();
  const finalCohorts: Cohort[] = survivingCohorts.map((c, i) => {
    cohortOrderById.set(c.id, i + 1);
    return { id: c.id, order: i + 1, title: c.title, intent: c.intent };
  });

  const sortedLlm = [...survivingLlmLayers].sort((a, b) => {
    const ca = cohortOrderById.get(a.cohortId) ?? Number.POSITIVE_INFINITY;
    const cb = cohortOrderById.get(b.cohortId) ?? Number.POSITIVE_INFINITY;
    if (ca !== cb) return ca - cb;
    if (a.order !== b.order) return a.order - b.order;
    return a.origIndex - b.origIndex;
  });

  const orderedLayers: WLayer[] = [...sortedLlm];
  if (fallbackLayer !== null) orderedLayers.push(fallbackLayer);

  const generatedWLayer: WLayer | null =
    candidate.deterministic.generated !== null
      ? {
          id: candidate.deterministic.generated.id,
          cohortId: OTHER_COHORT_ID,
          order: 0,
          origIndex: 0,
          title: candidate.deterministic.generated.title,
          rationale: candidate.deterministic.generated.rationale,
          risk: candidate.deterministic.generated.risk,
          isFallback: false,
          rawDependsOn: [],
          diagram: null,
          hunks: candidate.deterministic.generated.hunks,
          kind: "generated",
        }
      : null;
  if (generatedWLayer !== null) orderedLayers.push(generatedWLayer);

  const needOtherCohort = fallbackLayer !== null || generatedWLayer !== null || movedLayerToOther;
  const layerOrderById = new Map<string, number>();
  const finalLayers: Layer[] = orderedLayers.map((layer, i) => {
    layerOrderById.set(layer.id, i + 1);
    const diagram: Diagram | null =
      layer.diagram === null
        ? null
        : {
            type: layer.diagram.type,
            title: layer.diagram.title,
            mermaid: layer.diagram.mermaid,
            node_links: layer.diagram.nodeLinks,
          };
    return {
      id: layer.id,
      cohort_id: layer.cohortId,
      order: i + 1,
      title: layer.title,
      rationale: layer.rationale,
      risk: layer.risk,
      is_fallback: layer.isFallback,
      diagram,
      hunks: layer.hunks,
    };
  });

  // ---- Step 10a: depends_on ----
  const finalLayerById = new Map<string, Layer>();
  for (const l of finalLayers) finalLayerById.set(l.id, l);
  const llmFinalIds = new Set<string>();
  for (const w of orderedLayers) if (w.kind === "llm") llmFinalIds.add(w.id);
  for (const w of orderedLayers) {
    if (w.kind !== "llm" || w.rawDependsOn.length === 0) continue;
    const thisOrder = layerOrderById.get(w.id) as number;
    const kept: Array<{ ref: string; target: string; order: number }> = [];
    const seenTargets = new Set<string>();
    for (const ref of w.rawDependsOn) {
      const resolved = resolveMergedLayer(layerIdRemap.has(ref) ? (layerIdRemap.get(ref) as string) : ref);
      const targetOrder = llmFinalIds.has(resolved) ? layerOrderById.get(resolved) : undefined;
      if (targetOrder !== undefined && targetOrder < thisOrder && !seenTargets.has(resolved)) {
        seenTargets.add(resolved);
        kept.push({ ref, target: resolved, order: targetOrder });
      } else {
        report.droppedDependsOn.push(`${w.id}->${ref}`);
      }
    }
    kept.sort((a, b) => a.order - b.order);
    if (kept.length > PROSE_LIMITS.dependsOnMax) {
      for (const k of kept.slice(PROSE_LIMITS.dependsOnMax)) report.droppedDependsOn.push(`${w.id}->${k.ref}`);
      kept.length = PROSE_LIMITS.dependsOnMax;
    }
    if (kept.length > 0) (finalLayerById.get(w.id) as Layer).depends_on = kept.map((k) => k.target);
  }

  const cohorts: Cohort[] = [...finalCohorts];
  if (needOtherCohort) {
    cohorts.push({
      id: OTHER_COHORT_ID,
      order: finalCohorts.length + 1,
      title: OTHER_COHORT_TITLE,
      intent: OTHER_COHORT_INTENT,
    });
  }

  const severityRank: Record<Finding["severity"], number> = { critical: 0, major: 1, minor: 2 };
  const findings: Finding[] = findingsAfterAnchor
    .slice()
    .sort((a, b) => {
      const la = layerOrderById.get(a.layerId) ?? Number.POSITIVE_INFINITY;
      const lb = layerOrderById.get(b.layerId) ?? Number.POSITIVE_INFINITY;
      if (la !== lb) return la - lb;
      if (severityRank[a.severity] !== severityRank[b.severity])
        return severityRank[a.severity] - severityRank[b.severity];
      if (a.file !== b.file) return a.file < b.file ? -1 : 1;
      if (a.start !== b.start) return a.start - b.start;
      return a.origIndex - b.origIndex;
    })
    .map((f) => {
      const finding: Finding = {
        id: f.id,
        severity: f.severity,
        category: f.category,
        title: f.title,
        explanation: f.explanation,
        location: { file: f.file, start_line: f.start, end_line: f.end, side: f.side },
        layer_id: f.layerId,
      };
      if (f.suggestion !== null) finding.suggestion_code = f.suggestion;
      return finding;
    });

  const artifact: ChangeStackArtifactV1 = {
    schema_version: "1.0",
    snapshot: candidate.snapshot,
    overview: {
      headline: overview.headline,
      narrative: overview.narrative,
      summary: overview.summary,
      key_points: overview.key_points,
      risk_level: overview.risk_level,
      blast_radius: {
        affected_modules: overview.affected_modules,
        upstream_callers: candidate.upstreamCallers,
        breaking_risks: overview.breaking_risks,
      },
    },
    cohorts,
    layers: finalLayers,
    findings,
    semantic_moves: candidate.moves,
  };

  // ---- Step 10b: humanize ----
  humanizeArtifact(artifact, {
    manifest,
    moves: candidate.moves,
    layerIdRemap,
    findingIdRemap,
    cohortIdRemap,
    finalLayerOrderById: layerOrderById,
    finalFindingIds: new Set(findings.map((f) => f.id)),
    finalCohortIds: new Set(cohorts.map((c) => c.id)),
    quoteLines,
    report,
  });

  const parsed = ChangeStackArtifactV1Schema.safeParse(artifact);
  if (!parsed.success) {
    throw new AnalyzerError("INTERNAL", `Stage D produced an invalid artifact: ${parsed.error.message.slice(0, 300)}`);
  }
  return { artifact: parsed.data, report };
}
