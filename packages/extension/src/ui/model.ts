import {
  CLIENT_REMAINING_LAYER_ID,
  CLIENT_REMAINING_LAYER_TITLE,
  type Diagram,
  type FileStatus,
  type Finding,
  GENERATED_LAYER_ID,
  type HunkComplexity,
  hunkLabel,
  type ParsedDiffFile,
  type ParsedHunk,
  type ParsedLine,
  type SemanticMove,
} from "@open-changestack/schema";
import type { WorkspaceData } from "../content/loader.ts";

export function isMovedLine(
  line: Pick<ParsedLine, "kind" | "oldLine" | "newLine">,
  moves: SemanticMove[],
  oldSidePath: string,
  headPath: string,
): boolean {
  for (const move of moves) {
    if (line.kind === "del") {
      if (
        oldSidePath === move.from.file &&
        line.oldLine !== null &&
        line.oldLine >= move.from.start_line &&
        line.oldLine <= move.from.end_line
      ) {
        return true;
      }
    } else if (
      headPath === move.to.file &&
      line.newLine !== null &&
      line.newLine >= move.to.start_line &&
      line.newLine <= move.to.end_line
    ) {
      return true;
    }
  }
  return false;
}

export function isFocusLine(
  line: Pick<ParsedLine, "oldLine" | "newLine">,
  focusLines: ReadonlySet<number>,
  newLines: number,
): boolean {
  if (focusLines.size === 0) return false;
  const lineNo = newLines === 0 ? line.oldLine : line.newLine;
  return lineNo !== null && focusLines.has(lineNo);
}

export interface DisplayHunk {
  hunkId: string;
  file: string;
  note: string | null;
  focusLines: number[] | null;
  hunk: ParsedHunk | null;
  stale: boolean;
  complexity?: HunkComplexity | null;
  label?: string;
}

export interface DisplayFileGroup {
  path: string;
  oldPath: string | null;
  status: FileStatus | null;
  isBinary: boolean;
  hunks: DisplayHunk[];
  additions: number;
  deletions: number;
}

export interface DisplayLayer {
  id: string;
  cohortId: string;
  order: number;
  title: string;
  rationale: string;
  risk: "low" | "medium" | "high";
  isGenerated: boolean;
  isVirtual: boolean;
  diagram: Diagram | null;
  files: DisplayFileGroup[];
  hunks: DisplayHunk[];
  stats: { files: number; additions: number; deletions: number };
  findings: Finding[];
  moves: SemanticMove[];
  dependsOn?: Array<{ id: string; order: number; title: string }>;
}

export interface DisplayCohort {
  order: number;
  title: string;
  layers: DisplayLayer[];
  id?: string;
}

export interface DisplayModel {
  cohorts: DisplayCohort[];
  layers: DisplayLayer[];
  filesByPath: ReadonlyMap<string, ParsedDiffFile>;
  layerOfHunk(hunkId: string): { id: string; order: number; title: string } | null;
  findings?: Finding[];
}

export function statsLine(stats: { files: number; additions: number; deletions: number }): string {
  const files = `${stats.files} ${stats.files === 1 ? "file" : "files"}`;
  return `${files} · +${stats.additions} −${stats.deletions}`;
}

export interface AskSelection {
  side: "LEFT" | "RIGHT";
  startLine: number;
  endLine: number;
}

export function askAiSelection(hunk: Pick<ParsedHunk, "additions" | "coords">): AskSelection {
  const c = hunk.coords;
  if (hunk.additions === 0) {
    const startLine = c.oldStart;
    return { side: "LEFT", startLine, endLine: startLine + Math.max(c.oldLines, 1) - 1 };
  }
  const startLine = c.newStart;
  return { side: "RIGHT", startLine, endLine: startLine + Math.max(c.newLines, 1) - 1 };
}

export function askAiCode(hunk: Pick<ParsedHunk, "lines">): string {
  return hunk.lines.map((l) => `${l.kind === "add" ? "+" : l.kind === "del" ? "-" : " "}${l.content}`).join("\n");
}

export function editLinesFor(layer: DisplayLayer, move: SemanticMove): string[] {
  const covered = new Set(move.covered_hunk_ids);
  const lines: string[] = [];
  for (const dh of layer.hunks) {
    if (!covered.has(dh.hunkId) || !dh.hunk) continue;
    const oldSidePath = dh.hunk.oldPath ?? dh.hunk.path;
    const headPath = dh.hunk.path;
    for (const line of dh.hunk.lines) {
      if (line.kind === "del") {
        if (
          oldSidePath === move.from.file &&
          line.oldLine !== null &&
          line.oldLine >= move.from.start_line &&
          line.oldLine <= move.from.end_line
        ) {
          lines.push(`- ${line.content}`);
        }
      } else if (
        headPath === move.to.file &&
        line.newLine !== null &&
        line.newLine >= move.to.start_line &&
        line.newLine <= move.to.end_line
      ) {
        lines.push(`${line.kind === "add" ? "+" : " "} ${line.content}`);
      }
    }
  }
  return lines;
}

function groupFiles(hunks: DisplayHunk[], filesByPath: ReadonlyMap<string, ParsedDiffFile>): DisplayFileGroup[] {
  const order: string[] = [];
  const byPath = new Map<string, DisplayHunk[]>();
  for (const dh of hunks) {
    let list = byPath.get(dh.file);
    if (!list) {
      list = [];
      byPath.set(dh.file, list);
      order.push(dh.file);
    }
    list.push(dh);
  }
  return order.map((path) => {
    const list = byPath.get(path) ?? [];
    const live = list.filter((dh) => dh.hunk !== null);
    const stale = list.filter((dh) => dh.hunk === null);
    live.sort(
      (a, b) =>
        (a.hunk?.coords.newStart ?? 0) - (b.hunk?.coords.newStart ?? 0) ||
        (a.hunk?.coords.oldStart ?? 0) - (b.hunk?.coords.oldStart ?? 0),
    );
    const groupHunks = [...live, ...stale];
    const file = filesByPath.get(path) ?? null;
    let additions = 0;
    let deletions = 0;
    for (const dh of live) {
      additions += dh.hunk?.additions ?? 0;
      deletions += dh.hunk?.deletions ?? 0;
    }
    return {
      path,
      oldPath: file?.oldPath ?? null,
      status: file?.status ?? null,
      isBinary: file?.isBinary ?? false,
      hunks: groupHunks,
      additions,
      deletions,
    };
  });
}

function statsOf(files: DisplayFileGroup[]): { files: number; additions: number; deletions: number } {
  let fileCount = 0;
  let additions = 0;
  let deletions = 0;
  for (const f of files) {
    if (f.hunks.some((h) => h.hunk !== null)) fileCount++;
    additions += f.additions;
    deletions += f.deletions;
  }
  return { files: fileCount, additions, deletions };
}

export function buildModel(data: WorkspaceData): DisplayModel {
  const { artifact, hydration } = data;
  const filesByPath = new Map<string, ParsedDiffFile>();
  for (const file of data.files) filesByPath.set(file.path, file);

  const findingsByLayer = new Map<string, Finding[]>();
  for (const finding of artifact.findings) {
    const list = findingsByLayer.get(finding.layer_id) ?? [];
    list.push(finding);
    findingsByLayer.set(finding.layer_id, list);
  }

  const movesFor = (hunkIds: Set<string>): SemanticMove[] =>
    artifact.semantic_moves.filter((m) => m.covered_hunk_ids.some((id) => hunkIds.has(id)));

  const layers: DisplayLayer[] = hydration.layers.map(({ layer, refs }) => {
    const hunkIds = new Set(refs.map((r) => r.ref.hunk_id));
    const isGenerated = layer.id === GENERATED_LAYER_ID;
    const displayHunks: DisplayHunk[] = refs.map(({ ref, live }) => ({
      hunkId: ref.hunk_id,
      file: ref.file,
      note: ref.note ?? null,
      focusLines: ref.focus_lines ?? null,
      hunk: live,
      stale: live === null,
      complexity: isGenerated ? null : (ref.complexity ?? null),
      label: live ? hunkLabel(live.path, live.coords) : ref.file,
    }));
    const files = groupFiles(displayHunks, filesByPath);
    return {
      id: layer.id,
      cohortId: layer.cohort_id,
      order: layer.order,
      title: layer.title,
      rationale: layer.rationale,
      risk: layer.risk,
      isGenerated,
      isVirtual: false,
      diagram: layer.diagram,
      files,
      hunks: files.flatMap((f) => f.hunks),
      stats: statsOf(files),
      findings: findingsByLayer.get(layer.id) ?? [],
      moves: movesFor(hunkIds),
    };
  });

  if (hydration.remaining.length > 0) {
    const maxOrder = layers.reduce((max, l) => Math.max(max, l.order), 0);
    const displayHunks: DisplayHunk[] = hydration.remaining.map((hunk) => ({
      hunkId: hunk.id,
      file: hunk.path,
      note: null,
      focusLines: null,
      hunk,
      stale: false,
      complexity: null,
      label: hunkLabel(hunk.path, hunk.coords),
    }));
    const files = groupFiles(displayHunks, filesByPath);
    layers.push({
      id: CLIENT_REMAINING_LAYER_ID,
      cohortId: CLIENT_REMAINING_LAYER_ID,
      order: maxOrder + 1,
      title: CLIENT_REMAINING_LAYER_TITLE,
      rationale: "Hunks present in the live diff that the published walkthrough did not cover.",
      risk: "low",
      isGenerated: false,
      isVirtual: true,
      diagram: null,
      files,
      hunks: files.flatMap((f) => f.hunks),
      stats: statsOf(files),
      findings: [],
      moves: [],
    });
  }

  const layerInfo = new Map<string, { order: number; title: string }>();
  for (const layer of layers) layerInfo.set(layer.id, { order: layer.order, title: layer.title });
  hydration.layers.forEach(({ layer: artifactLayer }, index) => {
    const built = layers[index];
    if (!built) return;
    const deps = artifactLayer.depends_on ?? [];
    built.dependsOn = deps
      .filter((depId) => depId !== built.id && layerInfo.has(depId))
      .map((depId) => {
        const info = layerInfo.get(depId) as { order: number; title: string };
        return { id: depId, order: info.order, title: info.title };
      })
      .sort((a, b) => a.order - b.order);
  });

  const cohortMap = new Map<string, DisplayCohort>();
  for (const cohort of artifact.cohorts) {
    cohortMap.set(cohort.id, { id: cohort.id, order: cohort.order, title: cohort.title, layers: [] });
  }
  const maxCohortOrder = artifact.cohorts.reduce((max, c) => Math.max(max, c.order), 0);
  for (const layer of layers) {
    let cohort = cohortMap.get(layer.cohortId);
    if (!cohort) {
      cohort = { id: layer.cohortId, order: maxCohortOrder + 1, title: "Live diff", layers: [] };
      cohortMap.set(layer.cohortId, cohort);
    }
    cohort.layers.push(layer);
  }

  const cohorts = [...cohortMap.values()].filter((c) => c.layers.length > 0).sort((a, b) => a.order - b.order);

  const layerByHunk = new Map<string, { id: string; order: number; title: string }>();
  for (const layer of [...layers].sort((a, b) => a.order - b.order)) {
    for (const h of layer.hunks) {
      if (!layerByHunk.has(h.hunkId)) {
        layerByHunk.set(h.hunkId, { id: layer.id, order: layer.order, title: layer.title });
      }
    }
  }

  return {
    cohorts,
    layers,
    filesByPath,
    layerOfHunk: (hunkId: string) => layerByHunk.get(hunkId) ?? null,
    findings: [...artifact.findings],
  };
}
