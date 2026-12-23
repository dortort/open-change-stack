import type { MappedThread } from "../shared/hydrate.ts";
import type { ReviewThread } from "../shared/rpc.ts";
import { Badge } from "./components/ui/badge.tsx";

interface ThreadListProps {
  items: MappedThread[];
  selectedId: string | null;
  onSelect: (thread: ReviewThread) => void;
}

export function ThreadList({ items, selectedId, onSelect }: ThreadListProps): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-testid="ocs-thread-list">
      <h3 className="text-[13px] font-semibold text-foreground">Review threads ({items.length})</h3>
      {items.map((mt) => (
        <button
          key={mt.thread.id}
          type="button"
          className="ocs-thread-row ocs-focus"
          data-testid={`ocs-thread-entry-${mt.thread.id}`}
          data-active={selectedId === mt.thread.id ? "1" : undefined}
          onClick={() => onSelect(mt.thread)}
        >
          {mt.layerId === null ? (
            <Badge variant="outline" className="mr-1.5">
              outdated
            </Badge>
          ) : null}
          <span className="font-mono text-[12.5px]">
            {mt.thread.path}
            {mt.thread.line !== null ? `:${mt.thread.line}` : ""}
          </span>
        </button>
      ))}
    </div>
  );
}
