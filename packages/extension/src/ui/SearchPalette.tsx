import { useMemo, useState } from "react";
import { createSearchIndex, type SearchDoc, searchDocs } from "../shared/search.ts";
import { Badge } from "./components/ui/badge.tsx";
import { InlineText } from "./InlineText.tsx";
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
        className="w-full border-b border-border bg-transparent px-3.5 py-3 text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
        data-testid="ocs-search-input"
        placeholder="Search layers, findings and files"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCursor(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="max-h-80 overflow-y-auto p-1">
        {results.map((doc, i) => (
          <button
            key={doc.id}
            type="button"
            className="ocs-thread-row ocs-focus"
            data-testid={`ocs-search-result-${doc.id}`}
            data-active={i === cursor ? "1" : undefined}
            onClick={() => onSelect(doc)}
          >
            <Badge variant="outline">{KIND_LABEL[doc.kind]}</Badge>
            <span className="truncate text-[13px] text-foreground">
              {doc.kind === "file" ? doc.title : <InlineText text={doc.title} links={false} />}
            </span>
          </button>
        ))}
        {results.length === 0 && query.trim() !== "" ? (
          <div className="p-3 text-[13px] text-muted-foreground">No matches.</div>
        ) : null}
      </div>
    </Overlay>
  );
}
