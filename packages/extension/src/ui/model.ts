import {
  CLIENT_REMAINING_LAYER_ID,
  CLIENT_REMAINING_LAYER_TITLE,
  type Diagram,
  type Finding,
  GENERATED_LAYER_ID,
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
  hunks: DisplayHunk[];
  findings: Finding[];
  moves: SemanticMove[];
}

export interface DisplayCohort {
  order: number;
  title: string;
  layers: DisplayLayer[];
}

export interface DisplayModel {
  cohorts: DisplayCohort[];
  layers: DisplayLayer[];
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

export function buildModel(data: WorkspaceData): DisplayModel {
  const { artifact, hydration } = data;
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
    return {
      id: layer.id,
      cohortId: layer.cohort_id,
      order: layer.order,
      title: layer.title,
      rationale: layer.rationale,
      risk: layer.risk,
      isGenerated: layer.id === GENERATED_LAYER_ID,
      isVirtual: false,
      diagram: layer.diagram,
      hunks: refs.map(({ ref, live }) => ({
        hunkId: ref.hunk_id,
        file: ref.file,
        note: ref.note ?? null,
        focusLines: ref.focus_lines ?? null,
        hunk: live,
        stale: live === null,
      })),
      findings: findingsByLayer.get(layer.id) ?? [],
      moves: movesFor(hunkIds),
    };
  });

  if (hydration.remaining.length > 0) {
    const maxOrder = layers.reduce((max, l) => Math.max(max, l.order), 0);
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
      hunks: hydration.remaining.map((hunk) => ({
        hunkId: hunk.id,
        file: hunk.path,
        note: null,
        focusLines: null,
        hunk,
        stale: false,
      })),
      findings: [],
      moves: [],
    });
  }

  const cohortMap = new Map<string, DisplayCohort>();
  for (const cohort of artifact.cohorts) {
    cohortMap.set(cohort.id, { order: cohort.order, title: cohort.title, layers: [] });
  }
  const maxCohortOrder = artifact.cohorts.reduce((max, c) => Math.max(max, c.order), 0);
  for (const layer of layers) {
    let cohort = cohortMap.get(layer.cohortId);
    if (!cohort) {
      cohort = { order: maxCohortOrder + 1, title: "Live diff", layers: [] };
      cohortMap.set(layer.cohortId, cohort);
    }
    cohort.layers.push(layer);
  }

  const cohorts = [...cohortMap.values()].filter((c) => c.layers.length > 0).sort((a, b) => a.order - b.order);

  return { cohorts, layers };
}
