import type { SemanticMove } from "@open-changestack/schema";
import { Button } from "./components/ui/button.tsx";

interface MoveBannerProps {
  move: SemanticMove;
  expanded: boolean;
  onToggle: () => void;
  editLines: string[];
}

export function MoveBanner({ move, expanded, onToggle, editLines }: MoveBannerProps): React.JSX.Element {
  const fromCount = move.from.end_line - move.from.start_line + 1;
  const pct = Math.round(move.similarity * 100);
  return (
    <div className="ocs-move-banner" data-testid="ocs-move-banner">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-[12.5px] leading-relaxed text-foreground">
            <div>
              <span className="text-muted-foreground">from</span> {move.from.file}:{move.from.start_line}-
              {move.from.end_line}
            </div>
            <div>
              <span className="text-muted-foreground">to</span> {move.to.file}:{move.to.start_line}-{move.to.end_line}
            </div>
          </div>
          <div className="mt-1.5 flex items-center gap-4 text-[12px] text-muted-foreground">
            <span className="ocs-tnum">{pct}% similar</span>
            <span className="ocs-tnum">{move.token_edits} token edits</span>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={onToggle} data-testid="ocs-move-toggle">
          {expanded ? "Collapse" : "Show edits"}
        </Button>
      </div>
      {expanded ? (
        <pre className="ocs-code-block mt-2.5">
          {editLines.length > 0 ? editLines.join("\n") : "Relocated code that differs only by the counted token edits."}
        </pre>
      ) : (
        <div className="mt-2 text-[12px] text-muted-foreground">{fromCount} unchanged moved lines collapsed</div>
      )}
    </div>
  );
}
