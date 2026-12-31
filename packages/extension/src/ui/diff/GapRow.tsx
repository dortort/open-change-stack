import { useState } from "react";
import type { FileGap, GapSegment } from "../../shared/context-gaps.ts";
import { useWorkspaceActions, useWorkspaceEnv } from "../workspace-context.tsx";
import { ROW_CAP, UnifiedRow } from "./DiffRows.tsx";
import { SplitContextRow } from "./SplitDiff.tsx";
import type { DiffMode } from "./useDiffMode.ts";

interface SegReveal {
  top: number;
  bottom: number;
  all: boolean;
  more: number;
}

const STEP = 20;
const SMALL_MAX = 40;
const EMPTY: SegReveal = { top: 0, bottom: 0, all: false, more: 0 };

interface GapRowProps {
  gap: FileGap;
  language: string | null;
  mode: DiffMode;
  lines: string[] | null;
  failed: boolean;
  onExpand: () => void;
}

export function GapRow({ gap, language, mode, lines, failed, onExpand }: GapRowProps): React.JSX.Element | null {
  const { openLayer } = useWorkspaceActions();
  const { liveHeadSha, layerOfHunk } = useWorkspaceEnv();
  const [reveal, setReveal] = useState<Record<number, SegReveal>>({});

  const unavailable = liveHeadSha === null;
  const rowsClass = mode === "split" ? "ocs-srows" : "ocs-urows";
  const segReveal = (idx: number): SegReveal => reveal[idx] ?? EMPTY;
  const patch = (idx: number, next: Partial<SegReveal>, fetch: boolean): void => {
    setReveal((prev) => ({ ...prev, [idx]: { ...(prev[idx] ?? EMPTY), ...next } }));
    if (fetch) onExpand();
  };
  const bumpTop = (idx: number): void => patch(idx, { top: segReveal(idx).top + STEP }, true);
  const bumpBottom = (idx: number): void => patch(idx, { bottom: segReveal(idx).bottom + STEP }, true);
  const setAll = (idx: number): void => patch(idx, { all: true }, true);
  const showMore = (idx: number): void => patch(idx, { more: segReveal(idx).more + 1 }, false);

  const testid = `ocs-gap-${gap.position}-${gap.anchorHunkId}`;
  const hasUnchanged = gap.segments.some((s) => s.kind === "unchanged");
  const blocked = (unavailable || failed) && hasUnchanged;

  const renderHunkSegment = (hunkId: string, key: number): React.JSX.Element => {
    const owner = layerOfHunk(hunkId);
    if (owner === null) {
      return (
        <div className="ocs-gap-controls" key={`h-${key}`}>
          <span className="ocs-gap-error">Changed in another layer</span>
        </div>
      );
    }
    return (
      <div className="ocs-gap-controls" key={`h-${key}`}>
        <button type="button" className="ocs-reveal" onClick={() => openLayer(owner.id, hunkId)}>
          Changed in layer {owner.order}
        </button>
      </div>
    );
  };

  const contextRow = (seg: Extract<GapSegment, { kind: "unchanged" }>, n: number): React.JSX.Element => {
    const oldNo = seg.oldStart + (n - seg.newStart);
    const content = lines?.[n - 1] ?? "";
    return mode === "split" ? (
      <SplitContextRow key={`c-${n}`} oldNo={oldNo} newNo={n} content={content} language={language} />
    ) : (
      <UnifiedRow key={`c-${n}`} kind="context" oldNo={oldNo} newNo={n} content={content} language={language} />
    );
  };

  const renderUnchangedSegment = (
    seg: Extract<GapSegment, { kind: "unchanged" }>,
    idx: number,
  ): React.JSX.Element | null => {
    const r = segReveal(idx);
    const requested = r.all || r.top > 0 || r.bottom > 0;
    if (requested && lines === null) {
      return (
        <div className="ocs-gap-controls" key={`u-${idx}`}>
          <span className="ocs-gap-error" data-testid="ocs-gap-loading">
            Loading…
          </span>
        </div>
      );
    }

    const isEof = seg.newEnd === null;
    const fetchedLen = lines ? lines.length : null;
    if (isEof && fetchedLen !== null && fetchedLen < seg.newStart) return null;
    const end = seg.newEnd ?? fetchedLen;
    const totalLen = end === null ? null : end - seg.newStart + 1;
    const small = !isEof && totalLen !== null && totalLen <= SMALL_MAX;

    let revealAll = r.all;
    if (totalLen !== null && r.top + r.bottom >= totalLen) revealAll = true;

    const topNums: number[] = [];
    const botNums: number[] = [];
    let moreCount = 0;
    if (lines !== null && end !== null) {
      const maxLine = Math.min(end, lines.length);
      const available = Math.max(0, maxLine - seg.newStart + 1);
      if (revealAll) {
        const shown = Math.min(available, ROW_CAP * (r.more + 1));
        for (let i = 0; i < shown; i++) topNums.push(seg.newStart + i);
        moreCount = available - shown;
      } else {
        const topShown = Math.min(r.top, available);
        for (let i = 0; i < topShown; i++) topNums.push(seg.newStart + i);
        const botShown = Math.min(r.bottom, available - topShown);
        for (let i = botShown - 1; i >= 0; i--) botNums.push(maxLine - i);
      }
    }

    let controls: React.JSX.Element | null = null;
    if (moreCount > 0) {
      controls = (
        <div className="ocs-gap-controls" key={`ctl-${idx}`}>
          <button type="button" className="ocs-reveal" data-testid="ocs-gap-more" onClick={() => showMore(idx)}>
            Show {moreCount} more lines
          </button>
        </div>
      );
    } else if (!revealAll) {
      controls = small ? (
        <div className="ocs-gap-controls" key={`ctl-${idx}`}>
          <button type="button" className="ocs-reveal" onClick={() => setAll(idx)}>
            Expand {totalLen} unchanged lines
          </button>
        </div>
      ) : (
        <div className="ocs-gap-controls" key={`ctl-${idx}`}>
          <button type="button" className="ocs-reveal" data-testid="ocs-gap-up" onClick={() => bumpBottom(idx)}>
            Expand up
          </button>
          <button type="button" className="ocs-reveal" data-testid="ocs-gap-down" onClick={() => bumpTop(idx)}>
            Expand down
          </button>
          <button type="button" className="ocs-reveal" data-testid="ocs-gap-all" onClick={() => setAll(idx)}>
            Expand all
          </button>
        </div>
      );
    }

    if (topNums.length === 0 && botNums.length === 0 && controls === null) return null;

    return (
      <div key={`u-${idx}`}>
        {topNums.length > 0 ? <div className={rowsClass}>{topNums.map((n) => contextRow(seg, n))}</div> : null}
        {controls}
        {botNums.length > 0 ? <div className={rowsClass}>{botNums.map((n) => contextRow(seg, n))}</div> : null}
      </div>
    );
  };

  const children: React.JSX.Element[] = [];
  gap.segments.forEach((seg, idx) => {
    if (seg.kind === "hunk") {
      children.push(renderHunkSegment(seg.hunkId, idx));
    } else if (!blocked) {
      const node = renderUnchangedSegment(seg, idx);
      if (node) children.push(node);
    }
  });
  if (blocked) {
    children.push(
      <div className="ocs-gap-error" data-testid="ocs-gap-error" key="err">
        Context unavailable
      </div>,
    );
  }

  if (children.length === 0) return null;

  return (
    <div className="ocs-gap-row" data-testid={testid}>
      {children}
    </div>
  );
}
