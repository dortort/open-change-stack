import type { ParsedHunk, SemanticMove } from "@open-changestack/schema";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useCallback, useRef, useState } from "react";
import { fileGaps } from "../../shared/context-gaps.ts";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { HunkView } from "../HunkView.tsx";
import { languageForPath } from "../highlight.ts";
import type { DisplayFileGroup } from "../model.ts";
import { useWorkspaceActions, useWorkspaceEnv } from "../workspace-context.tsx";
import { GapRow } from "./GapRow.tsx";
import type { DiffMode } from "./useDiffMode.ts";

interface FileSectionProps {
  index: number;
  file: DisplayFileGroup;
  viewed: ReadonlySet<string>;
  activeHunkId: string | null;
  forcedHunkId: string | null;
  revealHunkId?: string | null;
  revealSeq?: number;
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
  forcedHunkId,
  revealHunkId = null,
  revealSeq = 0,
  moves,
  mode,
  onToggleHunkViewed,
  onCommentHunk,
}: FileSectionProps): React.JSX.Element {
  const { setHunksViewed } = useWorkspaceActions();
  const { fetchFileLines, filesByPath, liveHeadSha } = useWorkspaceEnv();
  const [collapsed, setCollapsed] = useState(false);
  const [fetched, setFetched] = useState<{ sha: string | null; lines: string[] | null; failed: boolean }>({
    sha: liveHeadSha,
    lines: null,
    failed: false,
  });
  const fetchingRef = useRef(false);
  if (fetched.sha !== liveHeadSha) {
    fetchingRef.current = false;
    setFetched({ sha: liveHeadSha, lines: null, failed: false });
  }

  const ensureFetch = useCallback((): void => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    const sha = liveHeadSha;
    void fetchFileLines(file.path).then(
      (res) =>
        setFetched((prev) =>
          prev.sha !== sha
            ? prev
            : res.ok
              ? { sha, lines: res.lines, failed: false }
              : { sha, lines: null, failed: true },
        ),
      () => setFetched((prev) => (prev.sha !== sha ? prev : { sha, lines: null, failed: true })),
    );
  }, [fetchFileLines, file.path, liveHeadSha]);

  const groupHunkIds = file.hunks.map((h) => h.hunkId);
  const allViewed = groupHunkIds.length > 0 && groupHunkIds.every((id) => viewed.has(id));
  const forcedOpen = forcedHunkId !== null && groupHunkIds.includes(forcedHunkId);
  const open = forcedOpen || !collapsed;

  const [lastRevealSeq, setLastRevealSeq] = useState(revealSeq);
  if (revealSeq !== lastRevealSeq) {
    setLastRevealSeq(revealSeq);
    if (revealHunkId !== null && collapsed && groupHunkIds.includes(revealHunkId)) setCollapsed(false);
  }

  const language = languageForPath(file.path);
  const pathLabel = file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path;

  const liveHunks = file.hunks.filter((h) => h.hunk !== null);
  const staleHunks = file.hunks.filter((h) => h.hunk === null);
  const liveParsed = liveHunks.map((h) => h.hunk).filter((h): h is ParsedHunk => h !== null);

  const envFile = filesByPath.get(file.path);
  const gapFile = envFile
    ? { status: envFile.status, isBinary: envFile.isBinary, hunks: envFile.hunks }
    : file.status !== null
      ? { status: file.status, isBinary: file.isBinary, hunks: liveParsed }
      : null;
  const gaps =
    gapFile && liveParsed.length > 0
      ? fileGaps(
          gapFile,
          liveParsed.map((h) => h.id),
        )
      : [];
  const gapsBefore = new Map(gaps.filter((g) => g.position === "before").map((g) => [g.anchorHunkId, g]));
  const gapAfter = gaps.find((g) => g.position === "after") ?? null;

  const movesFor = (hunkId: string): SemanticMove[] => moves.filter((m) => m.covered_hunk_ids.includes(hunkId));

  return (
    <section className="ocs-file-section" data-testid={`ocs-file-${index}`} data-ocs-file={file.path}>
      <header className="ocs-file-head">
        <span className="ocs-file-path" title={pathLabel}>
          {pathLabel}
        </span>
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
            aria-label={`Mark all changes in ${file.path} viewed`}
          />
          Viewed
        </span>
        <Button
          variant="ghost"
          size="icon"
          data-testid={`ocs-file-toggle-${index}`}
          aria-expanded={open}
          disabled={forcedOpen}
          aria-label={
            forcedOpen
              ? `${file.path} stays open while it holds the active hunk`
              : open
                ? `Collapse ${file.path}`
                : `Expand ${file.path}`
          }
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
                {before ? (
                  <GapRow
                    key={`gap-${liveHeadSha ?? "none"}`}
                    gap={before}
                    language={language}
                    mode={mode}
                    lines={fetched.lines}
                    failed={fetched.failed}
                    onExpand={ensureFetch}
                  />
                ) : null}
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
          {gapAfter ? (
            <GapRow
              key={`gap-${liveHeadSha ?? "none"}`}
              gap={gapAfter}
              language={language}
              mode={mode}
              lines={fetched.lines}
              failed={fetched.failed}
              onExpand={ensureFetch}
            />
          ) : null}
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
