import type { ParsedHunk, SemanticMove } from "@open-changestack/schema";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { fileGaps } from "../../shared/context-gaps.ts";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { HunkView } from "../HunkView.tsx";
import { languageForPath } from "../highlight.ts";
import type { DisplayFileGroup } from "../model.ts";
import { useWorkspaceActions } from "../workspace-context.tsx";
import { GapRow } from "./GapRow.tsx";
import type { DiffMode } from "./useDiffMode.ts";

interface FileSectionProps {
  index: number;
  file: DisplayFileGroup;
  viewed: ReadonlySet<string>;
  activeHunkId: string | null;
  moves: SemanticMove[];
  mode: DiffMode;
  onToggleHunkViewed: (hunkId: string) => void;
  onCommentHunk: (hunkId: string) => void;
}

export function FileSection({
  index,
  file,
  viewed,
  activeHunkId,
  moves,
  mode,
  onToggleHunkViewed,
  onCommentHunk,
}: FileSectionProps): React.JSX.Element {
  const { setHunksViewed } = useWorkspaceActions();
  const [collapsed, setCollapsed] = useState(false);

  const groupHunkIds = file.hunks.map((h) => h.hunkId);
  const allViewed = groupHunkIds.length > 0 && groupHunkIds.every((id) => viewed.has(id));
  const containsActive = activeHunkId !== null && groupHunkIds.includes(activeHunkId);
  const open = containsActive || !collapsed;

  const language = languageForPath(file.path);
  const pathLabel = file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path;

  const liveHunks = file.hunks.filter((h) => h.hunk !== null);
  const staleHunks = file.hunks.filter((h) => h.hunk === null);
  const liveParsed = liveHunks.map((h) => h.hunk).filter((h): h is ParsedHunk => h !== null);

  const gaps =
    file.status !== null && liveParsed.length > 0
      ? fileGaps(
          { status: file.status, isBinary: file.isBinary, hunks: liveParsed },
          liveParsed.map((h) => h.id),
        )
      : [];
  const gapsBefore = new Map(gaps.filter((g) => g.position === "before").map((g) => [g.anchorHunkId, g]));
  const gapAfter = gaps.find((g) => g.position === "after") ?? null;

  const movesFor = (hunkId: string): SemanticMove[] => moves.filter((m) => m.covered_hunk_ids.includes(hunkId));

  return (
    <section className="ocs-file-section" data-testid={`ocs-file-${index}`} data-ocs-file={file.path}>
      <header className="ocs-file-head">
        <span className="ocs-file-path">{pathLabel}</span>
        {file.status ? (
          <Badge variant="outline" className="ocs-file-badge">
            {file.status}
          </Badge>
        ) : null}
        <span className="ocs-file-stat ocs-tnum">
          +{file.additions} −{file.deletions}
        </span>
        <span className="ocs-file-spacer" />
        <span className="ocs-file-viewed">
          <Checkbox
            checked={allViewed}
            onCheckedChange={() => setHunksViewed(groupHunkIds, !allViewed)}
            data-testid={`ocs-file-viewed-${index}`}
            aria-label={`Mark ${file.path} viewed`}
          />
          Viewed
        </span>
        <Button
          variant="ghost"
          size="icon"
          data-testid={`ocs-file-toggle-${index}`}
          aria-expanded={open}
          aria-label={open ? `Collapse ${file.path}` : `Expand ${file.path}`}
          onClick={() => setCollapsed((c) => !c)}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
        </Button>
      </header>
      {open ? (
        <div className="ocs-file-body">
          {liveHunks.map((h) => {
            const before = gapsBefore.get(h.hunkId);
            return (
              <Fragment key={h.hunkId}>
                {before ? <GapRow gap={before} path={file.path} language={language} /> : null}
                <HunkView
                  hunk={h}
                  viewed={viewed.has(h.hunkId)}
                  active={activeHunkId === h.hunkId}
                  moves={movesFor(h.hunkId)}
                  mode={mode}
                  onToggleViewed={() => onToggleHunkViewed(h.hunkId)}
                  onComment={() => onCommentHunk(h.hunkId)}
                />
              </Fragment>
            );
          })}
          {gapAfter ? <GapRow gap={gapAfter} path={file.path} language={language} /> : null}
          {staleHunks.map((h) => (
            <HunkView
              key={h.hunkId}
              hunk={h}
              viewed={viewed.has(h.hunkId)}
              active={activeHunkId === h.hunkId}
              moves={movesFor(h.hunkId)}
              mode={mode}
              onToggleViewed={() => onToggleHunkViewed(h.hunkId)}
              onComment={() => onCommentHunk(h.hunkId)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
