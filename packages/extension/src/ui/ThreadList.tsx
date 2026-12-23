import type { MappedThread } from "../shared/hydrate.ts";
import type { ReviewThread } from "../shared/rpc.ts";

interface ThreadListProps {
  items: MappedThread[];
  selectedId: string | null;
  onSelect: (thread: ReviewThread) => void;
}

export function ThreadList({ items, selectedId, onSelect }: ThreadListProps): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <div className="ocs-stack" data-testid="ocs-thread-list">
      <strong style={{ fontSize: 13 }}>Review threads ({items.length})</strong>
      {items.map((mt) => (
        <button
          key={mt.thread.id}
          type="button"
          className="ocs-layer-btn"
          data-testid={`ocs-thread-entry-${mt.thread.id}`}
          data-active={selectedId === mt.thread.id ? "1" : undefined}
          onClick={() => onSelect(mt.thread)}
        >
          <span className="ocs-layer-label">
            {mt.layerId === null ? (
              <span className="pill pill-muted" style={{ marginRight: 6, fontSize: 10.5 }}>
                outdated
              </span>
            ) : null}
            {mt.thread.path}
            {mt.thread.line !== null ? `:${mt.thread.line}` : ""}
          </span>
        </button>
      ))}
    </div>
  );
}
