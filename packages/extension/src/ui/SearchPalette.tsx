import { useMemo, useState } from "react";
import { createSearchIndex, type SearchDoc, searchDocs } from "../shared/search.ts";
import { Overlay, useAutoFocus } from "./Overlay.tsx";

interface SearchPaletteProps {
  docs: SearchDoc[];
  onSelect: (doc: SearchDoc) => void;
  onClose: () => void;
}

const KIND_LABEL: Record<SearchDoc["kind"], string> = {
  layer: "Layer",
  finding: "Finding",
  file: "File",
};

export function SearchPalette({ docs, onSelect, onClose }: SearchPaletteProps): React.JSX.Element {
  const index = useMemo(() => createSearchIndex(docs), [docs]);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const results = useMemo(() => searchDocs(index, query).slice(0, 20), [index, query]);
  const inputRef = useAutoFocus<HTMLInputElement>();

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const doc = results[cursor];
      if (doc) onSelect(doc);
    }
  };

  return (
    <Overlay testId="ocs-search" onClose={onClose}>
      <input
        ref={inputRef}
        className="ocs-input"
        data-testid="ocs-search-input"
        placeholder="Search layers, findings and files"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCursor(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div style={{ maxHeight: 320, overflowY: "auto" }}>
        {results.map((doc, i) => (
          <button
            key={doc.id}
            type="button"
            className="ocs-layer-btn"
            data-testid={`ocs-search-result-${doc.id}`}
            data-active={i === cursor ? "1" : undefined}
            onClick={() => onSelect(doc)}
          >
            <span className="ocs-layer-label">
              <span className="pill pill-muted" style={{ marginRight: 6, fontSize: 10.5 }}>
                {KIND_LABEL[doc.kind]}
              </span>
              {doc.title}
            </span>
          </button>
        ))}
        {results.length === 0 && query.trim() !== "" ? (
          <div style={{ padding: 12, color: "var(--ocs-text-muted)", fontSize: 13 }}>No matches.</div>
        ) : null}
      </div>
    </Overlay>
  );
}
