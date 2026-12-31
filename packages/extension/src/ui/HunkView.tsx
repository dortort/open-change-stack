import type { SemanticMove } from "@open-changestack/schema";
import { useMemo } from "react";
import { Badge } from "./components/ui/badge.tsx";
import { Button } from "./components/ui/button.tsx";
import { Checkbox } from "./components/ui/checkbox.tsx";
import { DiffRows } from "./diff/DiffRows.tsx";
import { SplitDiff } from "./diff/SplitDiff.tsx";
import type { DiffMode } from "./diff/useDiffMode.ts";
import { languageForPath } from "./highlight.ts";
import { InlineText } from "./InlineText.tsx";
import { type DisplayHunk, isMovedLine } from "./model.ts";

interface HunkViewProps {
  hunk: DisplayHunk;
  viewed: boolean;
  active: boolean;
  moves: SemanticMove[];
  mode: DiffMode;
  onToggleViewed: () => void;
  onComment: () => void;
}

export function HunkView({
  hunk,
  viewed,
  active,
  moves,
  mode,
  onToggleViewed,
  onComment,
}: HunkViewProps): React.JSX.Element {
  const live = hunk.hunk;
  const lines = useMemo(() => {
    if (!live) return [];
    const oldSidePath = live.oldPath ?? live.path;
    return moves.length > 0 ? live.lines.filter((l) => !isMovedLine(l, moves, oldSidePath, live.path)) : live.lines;
  }, [live, moves]);
  const language = languageForPath(hunk.file);
  const focus = useMemo(() => new Set(hunk.focusLines ?? []), [hunk.focusLines]);
  const focusNewLines = live ? live.coords.newLines : 0;

  return (
    <div
      className="ocs-hunk"
      data-active={active ? "1" : undefined}
      data-testid={`ocs-hunk-${hunk.hunkId}`}
      data-ocs-hunk={hunk.hunkId}
    >
      <div className="ocs-hunk-head">
        <span className="font-mono text-[12.5px] text-foreground">
          {live ? live.header : hunk.file}
          {hunk.stale ? (
            <Badge variant="outline" className="ml-2">
              not in current diff
            </Badge>
          ) : null}
        </span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <Checkbox
              checked={viewed}
              onCheckedChange={onToggleViewed}
              data-testid={`ocs-hunk-viewed-${hunk.hunkId}`}
              aria-label={`Mark ${hunk.file} viewed`}
            />
            viewed
          </span>
          {live ? (
            <Button variant="secondary" size="sm" onClick={onComment}>
              Comment
            </Button>
          ) : null}
        </span>
      </div>
      {hunk.note ? (
        <div className="px-2.5 py-1.5 text-[12.5px] text-muted-foreground">
          <InlineText text={hunk.note} />
        </div>
      ) : null}
      {live && lines.length > 0 ? (
        mode === "split" ? (
          <SplitDiff
            hunkId={hunk.hunkId}
            lines={lines}
            language={language}
            focus={focus}
            focusNewLines={focusNewLines}
          />
        ) : (
          <DiffRows
            hunkId={hunk.hunkId}
            lines={lines}
            language={language}
            focus={focus}
            focusNewLines={focusNewLines}
          />
        )
      ) : null}
    </div>
  );
}
