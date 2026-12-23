import type { SemanticMove } from "@open-changestack/schema";

interface MoveBannerProps {
  move: SemanticMove;
  expanded: boolean;
  onToggle: () => void;
  editLines: string[];
}

export function MoveBanner({ move, expanded, onToggle, editLines }: MoveBannerProps): React.JSX.Element {
  const fromCount = move.from.end_line - move.from.start_line + 1;
  return (
    <div className="ocs-move-banner" data-testid="ocs-move-banner">
      <div className="ocs-row" style={{ justifyContent: "space-between" }}>
        <span>
          Moved from {move.from.file}:{move.from.start_line}-{move.from.end_line} → {move.to.file}:{move.to.start_line}-
          {move.to.end_line} (sim {move.similarity} · {move.token_edits} token edits)
        </span>
        <button
          type="button"
          className="btn"
          style={{ padding: "2px 8px", fontSize: 11 }}
          onClick={onToggle}
          data-testid="ocs-move-toggle"
        >
          {expanded ? "Collapse" : "Show edits"}
        </button>
      </div>
      {expanded ? (
        <pre className="ocs-code-block" style={{ marginTop: 8 }}>
          {editLines.length > 0 ? editLines.join("\n") : "Relocated code that differs only by the counted token edits."}
        </pre>
      ) : (
        <div style={{ marginTop: 4, color: "var(--ocs-text-muted)" }}>{fromCount} unchanged moved lines collapsed</div>
      )}
    </div>
  );
}
