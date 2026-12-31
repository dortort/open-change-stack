import { type RefObject, useState } from "react";
import { Button } from "./components/ui/button.tsx";
import { DiagramView } from "./DiagramView.tsx";
import { FileSection } from "./diff/FileSection.tsx";
import { useDiffMode } from "./diff/useDiffMode.ts";
import { LayerHeader } from "./LayerHeader.tsx";
import { MoveBanner } from "./MoveBanner.tsx";
import { type DisplayLayer, editLinesFor } from "./model.ts";

const BASE_FILE_CAP = 30;
const FILE_STEP = 30;

interface CenterPaneProps {
  containerRef: RefObject<HTMLDivElement | null>;
  layer: DisplayLayer;
  viewed: ReadonlySet<string>;
  activeHunkId: string | null;
  routedHunkId: string | null;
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
  routedHunkId,
  expandedMoves,
  onToggleHunkViewed,
  onCommentHunk,
  onToggleMove,
  onNodeHunk,
}: CenterPaneProps): React.JSX.Element {
  const { effectiveMode, narrow, setMode } = useDiffMode();
  const files = layer.files ?? [];
  const [extra, setExtra] = useState(0);
  const [reveal, setReveal] = useState<{ hunkId: string; seq: number } | null>(null);
  const [lastLayer, setLastLayer] = useState(layer.id);
  if (lastLayer !== layer.id) {
    setLastLayer(layer.id);
    setExtra(0);
    setReveal(null);
  }

  const indexOfHunk = (hunkId: string | null): number =>
    hunkId !== null ? files.findIndex((f) => f.hunks.some((h) => h.hunkId === hunkId)) : -1;
  const activeIndex = indexOfHunk(activeHunkId);
  const routedIndex = indexOfHunk(routedHunkId);
  const revealIndex = indexOfHunk(reveal?.hunkId ?? null);
  const base = Math.max(BASE_FILE_CAP, activeIndex + 1, routedIndex + 1, revealIndex + 1);
  const shownCount = Math.min(files.length, base + extra);
  const remaining = files.length - shownCount;

  const revealAndScroll = (hunkId: string): void => {
    if (indexOfHunk(hunkId) >= 0) setReveal((prev) => ({ hunkId, seq: (prev?.seq ?? 0) + 1 }));
    onNodeHunk(hunkId);
  };

  return (
    <div className="ocs-center" data-testid="ocs-center" ref={containerRef}>
      <LayerHeader layer={layer} />
      {layer.diagram ? <DiagramView diagram={layer.diagram} onNodeHunk={revealAndScroll} /> : null}
      {layer.moves.map((move) => (
        <MoveBanner
          key={move.id}
          move={move}
          expanded={expandedMoves.has(move.id)}
          onToggle={() => onToggleMove(move.id)}
          editLines={editLinesFor(layer, move)}
        />
      ))}
      <div className="ocs-diff-toolbar" data-testid="ocs-diff-toolbar">
        <span className="ocs-diff-toolbar-label">Diff</span>
        <Button
          variant={effectiveMode === "unified" ? "default" : "secondary"}
          size="sm"
          data-testid="ocs-diff-mode-unified"
          aria-pressed={effectiveMode === "unified"}
          onClick={() => setMode("unified")}
        >
          Unified
        </Button>
        {narrow ? (
          <span className="ocs-split-tip" data-testid="ocs-split-tip-wrap">
            <Button
              variant={effectiveMode === "split" ? "default" : "secondary"}
              size="sm"
              data-testid="ocs-diff-mode-split"
              aria-pressed={effectiveMode === "split"}
              disabled
            >
              Split
            </Button>
            <span className="ocs-split-tip-text" data-testid="ocs-split-tip">
              Split view needs a wider window
            </span>
          </span>
        ) : (
          <Button
            variant={effectiveMode === "split" ? "default" : "secondary"}
            size="sm"
            data-testid="ocs-diff-mode-split"
            aria-pressed={effectiveMode === "split"}
            onClick={() => setMode("split")}
          >
            Split
          </Button>
        )}
      </div>
      {files.slice(0, shownCount).map((file, index) => (
        <FileSection
          key={`${layer.id}-${file.path}`}
          index={index}
          file={file}
          viewed={viewed}
          activeHunkId={activeHunkId}
          forcedHunkId={routedHunkId}
          revealHunkId={reveal?.hunkId ?? null}
          revealSeq={reveal?.seq ?? 0}
          moves={layer.moves}
          mode={effectiveMode}
          onToggleHunkViewed={onToggleHunkViewed}
          onCommentHunk={onCommentHunk}
        />
      ))}
      {remaining > 0 ? (
        <Button
          variant="secondary"
          size="sm"
          data-testid="ocs-files-more"
          onClick={() => setExtra((e) => e + FILE_STEP)}
        >
          Show {remaining} more files
        </Button>
      ) : null}
    </div>
  );
}
