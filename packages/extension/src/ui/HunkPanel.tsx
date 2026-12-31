import type { HunkComplexity } from "@open-changestack/schema";
import { useState } from "react";
import { InlineText } from "./InlineText.tsx";
import type { DisplayHunk, DisplayLayer } from "./model.ts";
import { useWorkspaceActions } from "./workspace-context.tsx";

type Filter = "all" | "high" | "medium" | "low" | "unrated";

function bucketOf(hunk: DisplayHunk): Exclude<Filter, "all"> {
  const c = hunk.complexity ?? null;
  return c === null ? "unrated" : (c as HunkComplexity);
}

function chipText(isGenerated: boolean, complexity: HunkComplexity | null | undefined): string {
  if (isGenerated) return "Not analyzed";
  if (complexity === "high") return "High";
  if (complexity === "medium") return "Medium";
  if (complexity === "low") return "Low";
  return "Unrated";
}

interface HunkPanelProps {
  layer: DisplayLayer;
  activeHunkId: string | null;
}

export function HunkPanel({ layer, activeHunkId }: HunkPanelProps): React.JSX.Element {
  const actions = useWorkspaceActions();
  const [filter, setFilter] = useState<Filter>("all");
  const anyUnrated = layer.hunks.some((h) => (h.complexity ?? null) === null);
  const filters: Filter[] = anyUnrated ? ["all", "high", "medium", "low", "unrated"] : ["all", "high", "medium", "low"];
  const visible = filter === "all" ? layer.hunks : layer.hunks.filter((h) => bucketOf(h) === filter);

  return (
    <div data-testid="ocs-hunk-panel" className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            className="ocs-chip ocs-focus"
            data-testid={`ocs-hunk-filter-${f}`}
            aria-pressed={filter === f}
            data-active={filter === f ? "1" : undefined}
            onClick={() => setFilter(f)}
          >
            {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      {visible.map((hunk) => {
        const complexity = layer.isGenerated ? null : (hunk.complexity ?? null);
        const bucket = layer.isGenerated ? "none" : bucketOf(hunk);
        return (
          <div
            key={hunk.hunkId}
            className="ocs-hunk-card"
            data-testid={`ocs-hunk-card-${hunk.hunkId}`}
            data-active={activeHunkId === hunk.hunkId ? "1" : undefined}
          >
            <button
              type="button"
              className="ocs-hunk-card-open ocs-focus"
              data-testid={`ocs-hunk-card-open-${hunk.hunkId}`}
              onClick={() => actions.focusHunk(hunk.hunkId)}
            >
              <span className="ocs-hunk-card-label">
                <InlineText text={hunk.label ?? hunk.file} links={false} />
              </span>
              <span
                className="ocs-hunk-complexity"
                data-testid={`ocs-hunk-complexity-${hunk.hunkId}`}
                data-complexity={bucket}
              >
                {chipText(layer.isGenerated, complexity)}
              </span>
            </button>
            {hunk.note ? (
              <div className="ocs-hunk-card-note ocs-clamp-4 text-[12.5px] text-muted-foreground">
                <InlineText text={hunk.note} />
              </div>
            ) : null}
            {hunk.stale ? null : (
              <button
                type="button"
                className="ocs-hunk-card-comment ocs-focus"
                data-testid={`ocs-hunk-card-comment-${hunk.hunkId}`}
                onClick={() => actions.commentOnHunk(hunk.hunkId)}
              >
                Comment
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
