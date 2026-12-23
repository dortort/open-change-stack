import type { SemanticMove } from "@open-changestack/schema";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import { Badge } from "./components/ui/badge.tsx";
import { Button } from "./components/ui/button.tsx";
import { Checkbox } from "./components/ui/checkbox.tsx";
import { highlightToHtml, languageForPath } from "./highlight.ts";
import { type DisplayHunk, isFocusLine, isMovedLine } from "./model.ts";

interface HunkViewProps {
  hunk: DisplayHunk;
  viewed: boolean;
  active: boolean;
  moves: SemanticMove[];
  onToggleViewed: () => void;
  onComment: () => void;
}

export function HunkView({ hunk, viewed, active, moves, onToggleViewed, onComment }: HunkViewProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null);
  const live = hunk.hunk;
  const oldSidePath = live ? (live.oldPath ?? live.path) : hunk.file;
  const headPath = live ? live.path : hunk.file;
  const lines =
    live && moves.length > 0
      ? live.lines.filter((l) => !isMovedLine(l, moves, oldSidePath, headPath))
      : (live?.lines ?? []);
  const language = languageForPath(hunk.file);
  const focus = new Set(hunk.focusLines ?? []);
  const focusNewLines = live ? live.coords.newLines : 0;

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 20,
    overscan: 12,
  });

  return (
    <div
      className="ocs-hunk"
      data-active={active ? "1" : undefined}
      data-testid={`ocs-hunk-${hunk.hunkId}`}
      data-ocs-hunk={hunk.hunkId}
    >
      <div className="ocs-hunk-head">
        <span className="font-mono text-[12.5px] text-foreground">
          {hunk.file}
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
      {hunk.note ? <div className="px-2.5 py-1.5 text-[12.5px] text-muted-foreground">{hunk.note}</div> : null}
      {live && lines.length > 0 ? (
        <div className="ocs-code" ref={scrollRef} style={{ maxHeight: 360, overflow: "auto" }}>
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((item) => {
              const line = lines[item.index];
              if (!line) return null;
              const marker = line.kind === "add" ? "+" : line.kind === "del" ? "-" : "";
              const lineNo = line.kind === "del" ? line.oldLine : line.newLine;
              const focused = isFocusLine(line, focus, focusNewLines);
              const cls = line.kind === "add" ? "ocs-line-add" : line.kind === "del" ? "ocs-line-del" : "";
              return (
                <div
                  key={item.key}
                  className={`ocs-line ${cls}`}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    transform: `translateY(${item.start}px)`,
                    height: item.size,
                    outline: focused ? "2px solid var(--ring)" : "none",
                    outlineOffset: "-2px",
                  }}
                >
                  <span className="ocs-line-no ocs-tnum">{lineNo ?? ""}</span>
                  <span className="ocs-line-mark">{marker}</span>
                  {/* biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js escapes source before adding spans */}
                  <span dangerouslySetInnerHTML={{ __html: highlightToHtml(line.content, language) }} />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
