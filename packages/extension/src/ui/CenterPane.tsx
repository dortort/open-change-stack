import type { SemanticMove } from "@open-changestack/schema";
import type { RefObject } from "react";
import { DiagramView } from "./DiagramView.tsx";
import { HunkView } from "./HunkView.tsx";
import { MoveBanner } from "./MoveBanner.tsx";
import type { DisplayLayer } from "./model.ts";

interface CenterPaneProps {
  containerRef: RefObject<HTMLDivElement | null>;
  layer: DisplayLayer;
  viewed: ReadonlySet<string>;
  expandedMoves: ReadonlySet<string>;
  onToggleHunkViewed: (hunkId: string) => void;
  onCommentHunk: (hunkId: string) => void;
  onToggleMove: (moveId: string) => void;
  onNodeHunk: (hunkId: string) => void;
}

function editLinesFor(layer: DisplayLayer, move: SemanticMove): string[] {
  const covered = new Set(move.covered_hunk_ids);
  const lines: string[] = [];
  for (const dh of layer.hunks) {
    if (!covered.has(dh.hunkId) || !dh.hunk) continue;
    for (const line of dh.hunk.lines) {
      const n = line.kind === "del" ? line.oldLine : line.newLine;
      if (line.kind === "del") {
        if (n !== null && n >= move.from.start_line && n <= move.from.end_line) lines.push(`- ${line.content}`);
      } else if (n !== null && n >= move.to.start_line && n <= move.to.end_line) {
        lines.push(`${line.kind === "add" ? "+" : " "} ${line.content}`);
      }
    }
  }
  return lines;
}

export function CenterPane({
  containerRef,
  layer,
  viewed,
  expandedMoves,
  onToggleHunkViewed,
  onCommentHunk,
  onToggleMove,
  onNodeHunk,
}: CenterPaneProps): React.JSX.Element {
  return (
    <div className="ocs-center" data-testid="ocs-center" ref={containerRef}>
      <h2 className="ocs-layer-title" data-testid="ocs-layer-title">
        {layer.title}
      </h2>
      <p className="ocs-rationale">{layer.rationale}</p>
      {layer.diagram ? <DiagramView diagram={layer.diagram} onNodeHunk={onNodeHunk} /> : null}
      {layer.moves.map((move) => (
        <MoveBanner
          key={move.id}
          move={move}
          expanded={expandedMoves.has(move.id)}
          onToggle={() => onToggleMove(move.id)}
          editLines={editLinesFor(layer, move)}
        />
      ))}
      {layer.hunks.map((hunk) => (
        <HunkView
          key={hunk.hunkId}
          hunk={hunk}
          viewed={viewed.has(hunk.hunkId)}
          moves={layer.moves.filter((m) => m.covered_hunk_ids.includes(hunk.hunkId))}
          onToggleViewed={() => onToggleHunkViewed(hunk.hunkId)}
          onComment={() => onCommentHunk(hunk.hunkId)}
        />
      ))}
    </div>
  );
}
