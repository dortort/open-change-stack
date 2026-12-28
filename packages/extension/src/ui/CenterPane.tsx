import type { RefObject } from "react";
import { DiagramView } from "./DiagramView.tsx";
import { HunkView } from "./HunkView.tsx";
import { InlineText } from "./InlineText.tsx";
import { MoveBanner } from "./MoveBanner.tsx";
import { type DisplayLayer, editLinesFor } from "./model.ts";

interface CenterPaneProps {
  containerRef: RefObject<HTMLDivElement | null>;
  layer: DisplayLayer;
  viewed: ReadonlySet<string>;
  activeHunkId: string | null;
  expandedMoves: ReadonlySet<string>;
  onToggleHunkViewed: (hunkId: string) => void;
  onCommentHunk: (hunkId: string) => void;
  onToggleMove: (moveId: string) => void;
  onNodeHunk: (hunkId: string) => void;
}

export function CenterPane({
  containerRef,
  layer,
  viewed,
  activeHunkId,
  expandedMoves,
  onToggleHunkViewed,
  onCommentHunk,
  onToggleMove,
  onNodeHunk,
}: CenterPaneProps): React.JSX.Element {
  return (
    <div className="ocs-center" data-testid="ocs-center" ref={containerRef}>
      <h2 className="ocs-layer-title" data-testid="ocs-layer-title">
        <InlineText text={layer.title} />
      </h2>
      <p className="ocs-rationale">
        <InlineText text={layer.rationale} />
      </p>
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
          active={activeHunkId === hunk.hunkId}
          moves={layer.moves.filter((m) => m.covered_hunk_ids.includes(hunk.hunkId))}
          onToggleViewed={() => onToggleHunkViewed(hunk.hunkId)}
          onComment={() => onCommentHunk(hunk.hunkId)}
        />
      ))}
    </div>
  );
}
