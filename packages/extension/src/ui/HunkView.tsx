import type { ParsedLine, SemanticMove } from "@open-changestack/schema";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import { highlightToHtml, languageForPath } from "./highlight.ts";
import type { DisplayHunk } from "./model.ts";

interface HunkViewProps {
  hunk: DisplayHunk;
  viewed: boolean;
  moves: SemanticMove[];
  onToggleViewed: () => void;
  onComment: () => void;
}

function isMovedLine(line: ParsedLine, moves: SemanticMove[]): boolean {
  for (const move of moves) {
    if (line.kind === "del") {
      if (line.oldLine !== null && line.oldLine >= move.from.start_line && line.oldLine <= move.from.end_line) {
        return true;
      }
    } else if (line.newLine !== null && line.newLine >= move.to.start_line && line.newLine <= move.to.end_line) {
      return true;
    }
  }
  return false;
}

export function HunkView({ hunk, viewed, moves, onToggleViewed, onComment }: HunkViewProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null);
  const live = hunk.hunk;
  const lines = live ? (moves.length > 0 ? live.lines.filter((l) => !isMovedLine(l, moves)) : live.lines) : [];
  const language = languageForPath(hunk.file);
  const focus = new Set(hunk.focusLines ?? []);

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 19,
    overscan: 12,
  });

  return (
    <div className="ocs-hunk" data-testid={`ocs-hunk-${hunk.hunkId}`} data-ocs-hunk={hunk.hunkId}>
      <div className="ocs-hunk-head">
        <span>
          {hunk.file}
          {hunk.stale ? (
            <span className="pill pill-muted" style={{ marginLeft: 8 }}>
              not in current diff
            </span>
          ) : null}
        </span>
        <span className="ocs-row">
          <label className="ocs-row" style={{ fontSize: 11, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={viewed}
              onChange={onToggleViewed}
              data-testid={`ocs-hunk-viewed-${hunk.hunkId}`}
            />
            viewed
          </label>
          {live ? (
            <button type="button" className="btn" style={{ padding: "2px 8px", fontSize: 11 }} onClick={onComment}>
              Comment
            </button>
          ) : null}
        </span>
      </div>
      {hunk.note ? (
        <div style={{ padding: "6px 10px", fontSize: 12.5, color: "var(--ocs-text-muted)" }}>{hunk.note}</div>
      ) : null}
      {live && lines.length > 0 ? (
        <div className="ocs-code" ref={scrollRef} style={{ maxHeight: 360, overflow: "auto" }}>
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((item) => {
              const line = lines[item.index];
              if (!line) return null;
              const marker = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ";
              const lineNo = line.kind === "del" ? line.oldLine : line.newLine;
              const focused = lineNo !== null && focus.has(lineNo);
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
                    outline: focused ? "2px solid var(--ocs-accent)" : "none",
                  }}
                >
                  <span className="ocs-line-no">{lineNo ?? ""}</span>
                  <span>{marker} </span>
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
