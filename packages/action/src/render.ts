import {
  type ChangeStackArtifactV1,
  COMMENT_MAX_CHARS,
  GENERATED_LAYER_ID,
  type Layer,
  renderPayloadBlock,
  STICKY_MARKER,
  type TransportEnvelope,
} from "@open-changestack/schema";
import { escapeBlock, escapeInline, escapeLeadingBlockMarker, escapeTableCell } from "./escape.ts";

export interface StickyRenderInput {
  artifact: ChangeStackArtifactV1;
  envelope: TransportEnvelope | null;
  gzipBytes: number;
  serverUrl: string;
  form: "full" | "no-diagram" | "trimmed";
}

const TRIMMED_NARRATIVE_MAX = 500;
const INSTALL_LINE = "_Install the Open Change Stack browser extension to review this pull request layer by layer._";

function moveSuffix(artifact: ChangeStackArtifactV1, layer: Layer): string {
  const layerHunkIds = new Set(layer.hunks.map((h) => h.hunk_id));
  let count = 0;
  for (const move of artifact.semantic_moves) {
    if (move.covered_hunk_ids.some((id) => layerHunkIds.has(id))) count += 1;
  }
  if (count === 1) return " (1 move collapsed)";
  if (count >= 2) return ` (${count} moves collapsed)`;
  return "";
}

function hunksCell(artifact: ChangeStackArtifactV1, layer: Layer): string {
  return `${layer.hunks.length}${moveSuffix(artifact, layer)}`;
}

function riskCell(layer: Layer): string {
  return layer.id === GENERATED_LAYER_ID ? "not analyzed" : layer.risk;
}

function layerRow(artifact: ChangeStackArtifactV1, layer: Layer): string {
  return `| ${layer.order} | ${escapeTableCell(layer.title)} | ${riskCell(layer)} | ${hunksCell(artifact, layer)} |`;
}

function list(items: string[], joiner: string): string {
  if (items.length === 0) return "none";
  return items.map((i) => escapeInline(i)).join(joiner);
}

function diagramSection(artifact: ChangeStackArtifactV1): string | null {
  const layer = artifact.layers
    .filter((l) => l.diagram !== null)
    .reduce<Layer | null>((best, l) => (best === null || l.order < best.order ? l : best), null);
  if (!layer || layer.diagram === null) return null;
  const d = layer.diagram;
  return [
    `#### Diagram: ${layer.order}. ${escapeInline(layer.title)}: ${escapeInline(d.title)}`,
    "```mermaid",
    d.mermaid,
    "```",
  ].join("\n");
}

interface BlastLists {
  affected_modules: string[];
  upstream_callers: string[];
  breaking_risks: string[];
}

function blastRadiusSection(br: BlastLists): string {
  return [
    "**Blast radius**",
    `- Affected modules: ${list(br.affected_modules, ", ")}`,
    `- Upstream callers: ${list(br.upstream_callers, ", ")}`,
    `- Breaking risks: ${list(br.breaking_risks, "; ")}`,
  ].join("\n");
}

function sentinelize(items: string[], drop: number): string[] {
  if (drop <= 0) return items;
  const keep = Math.max(0, items.length - drop);
  return [...items.slice(0, keep), `… ${drop} more`];
}

function reduceBlast(br: BlastLists, drop: number): BlastLists {
  let remaining = drop;
  const takeDrop = (len: number): number => {
    const d = Math.min(remaining, len);
    remaining -= d;
    return d;
  };
  const callersDrop = takeDrop(br.upstream_callers.length);
  const modulesDrop = takeDrop(br.affected_modules.length);
  const breakingDrop = takeDrop(br.breaking_risks.length);
  return {
    affected_modules: sentinelize(br.affected_modules, modulesDrop),
    upstream_callers: sentinelize(br.upstream_callers, callersDrop),
    breaking_risks: sentinelize(br.breaking_risks, breakingDrop),
  };
}

function tableHeader(): string {
  return ["| Order | Layer | Risk | Hunks |", "|---|---|---|---|"].join("\n");
}

function summaryText(artifact: ChangeStackArtifactV1): string | undefined {
  const s = artifact.overview.summary;
  return typeof s === "string" && s.length > 0 ? s : undefined;
}

function keyPointLines(artifact: ChangeStackArtifactV1): string[] {
  return (artifact.overview.key_points ?? []).map(
    (point) => `- ${escapeLeadingBlockMarker(escapeInline(point).replace(/^\s+/, ""))}`,
  );
}

function overviewSlot(artifact: ChangeStackArtifactV1, trimmed: boolean): string {
  const summary = summaryText(artifact);
  if (trimmed) {
    const source = summary ?? artifact.overview.narrative;
    return escapeBlock(source.slice(0, TRIMMED_NARRATIVE_MAX));
  }
  if (summary === undefined) return escapeBlock(artifact.overview.narrative);
  const block = escapeBlock(summary);
  const points = keyPointLines(artifact);
  return points.length > 0 ? `${block}\n\n${points.join("\n")}` : block;
}

function assemble(
  artifact: ChangeStackArtifactV1,
  input: StickyRenderInput,
  narrative: string,
  tableBody: string,
  includeDiagram: boolean,
  blast: BlastLists,
): string {
  const { overview, snapshot } = artifact;
  const sev = { critical: 0, major: 0, minor: 0 };
  for (const f of artifact.findings) sev[f.severity] += 1;
  const risk = { high: 0, medium: 0, low: 0 };
  for (const l of artifact.layers) risk[l.risk] += 1;
  const sha7 = snapshot.head_sha.slice(0, 7);
  const reviewUrl = `${input.serverUrl}/${snapshot.repo}/pull/${snapshot.pr_number}#changestack/overview?sha=${snapshot.head_sha}`;

  const sections: string[] = [
    `${STICKY_MARKER}\n## Change Stack: ${escapeInline(overview.headline)}`,
    `**Overall risk:** ${overview.risk_level} · **Findings:** ${sev.critical} critical · ${sev.major} major · ${sev.minor} minor · **Layers:** ${risk.high} high · ${risk.medium} medium · ${risk.low} low · **Snapshot:** \`${sha7}\``,
    `[Review Change Stack →](${reviewUrl})`,
    narrative,
    `${tableHeader()}\n${tableBody}`,
    blastRadiusSection(blast),
  ];

  if (includeDiagram) {
    const diagram = diagramSection(artifact);
    if (diagram !== null) sections.push(diagram);
  }

  sections.push(INSTALL_LINE);

  if (input.envelope !== null) {
    const size = input.envelope.mode === "inline" ? input.gzipBytes : input.envelope.size_bytes;
    sections.push(renderPayloadBlock(input.envelope, size));
  }

  return sections.join("\n\n");
}

export function renderStickyComment(input: StickyRenderInput): string {
  const { artifact, form } = input;

  const fullBlast = artifact.overview.blast_radius;

  if (form === "trimmed") {
    const narrative = overviewSlot(artifact, true);
    const rows = artifact.layers.map((l) => layerRow(artifact, l));
    const rowsBody = (kept: number): string => {
      const removed = rows.length - kept;
      const parts = rows.slice(0, kept);
      if (removed > 0) parts.push(`| … | ${removed} more layers: open the extension | | |`);
      return parts.join("\n");
    };

    for (let kept = rows.length; kept > 0; kept--) {
      const rendered = assemble(artifact, input, narrative, rowsBody(kept), false, fullBlast);
      if (rendered.length <= COMMENT_MAX_CHARS) return rendered;
    }

    const summaryRows = rowsBody(0);
    const total =
      fullBlast.affected_modules.length + fullBlast.upstream_callers.length + fullBlast.breaking_risks.length;
    for (let drop = 0; drop < total; drop++) {
      const rendered = assemble(artifact, input, narrative, summaryRows, false, reduceBlast(fullBlast, drop));
      if (rendered.length <= COMMENT_MAX_CHARS) return rendered;
    }
    return assemble(artifact, input, narrative, summaryRows, false, reduceBlast(fullBlast, total));
  }

  const narrative = overviewSlot(artifact, false);
  const tableBody = artifact.layers.map((l) => layerRow(artifact, l)).join("\n");
  return assemble(artifact, input, narrative, tableBody, form === "full", fullBlast);
}

function skipRemedyLine(a: { reason: string; forceLabel: string; forceable: boolean }): string | null {
  if (a.forceable) return `Add the \`${a.forceLabel}\` label to run the analysis anyway.`;
  if (a.reason.includes("above max-files")) return "Raise `max-files` or split the pull request to analyze it.";
  return null;
}

export function renderSkipNotice(a: {
  headSha: string;
  reason: string;
  forceLabel: string;
  forceable: boolean;
}): string {
  const sha7 = a.headSha.slice(0, 7);
  const remedy = skipRemedyLine(a);
  return [
    STICKY_MARKER,
    "### Change Stack skipped",
    `No walkthrough was generated for \`${sha7}\`: ${a.reason}.`,
    ...(remedy !== null ? [remedy] : []),
  ].join("\n");
}

export function renderSupersededNotice(a: {
  headSha: string;
  reason: string;
  forceLabel: string;
  forceable: boolean;
}): string {
  const sha7 = a.headSha.slice(0, 7);
  const remedy = skipRemedyLine(a);
  return [
    STICKY_MARKER,
    "### Change Stack superseded",
    `An earlier walkthrough was posted here, but at \`${sha7}\` the pull request no longer qualifies for analysis: ${a.reason}.`,
    ...(remedy !== null ? [remedy] : []),
  ].join("\n");
}
