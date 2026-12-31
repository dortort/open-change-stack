import { useState } from "react";
import type { FileGap, GapSegment } from "../../shared/context-gaps.ts";
import { useWorkspaceActions, useWorkspaceEnv } from "../workspace-context.tsx";
import { UnifiedRow } from "./DiffRows.tsx";
import { SplitContextRow } from "./SplitDiff.tsx";
import type { DiffMode } from "./useDiffMode.ts";

interface SegReveal {
  top: number;
  bottom: number;
  all: boolean;
}

const STEP = 20;
const SMALL_MAX = 40;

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
  const segReveal = (idx: number): SegReveal => reveal[idx] ?? { top: 0, bottom: 0, all: false };
  const bump = (idx: number, key: "top" | "bottom"): void => {
    setReveal((prev) => {
      const cur = prev[idx] ?? { top: 0, bottom: 0, all: false };
      return { ...prev, [idx]: { ...cur, [key]: cur[key] + STEP } };
    });
    onExpand();
  };
  const setAll = (idx: number): void => {
    setReveal((prev) => ({ ...prev, [idx]: { top: 0, bottom: 0, all: true } }));
    onExpand();
  };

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
    const totalLen =
      seg.newEnd === null
        ? lines
          ? Math.max(0, lines.length - seg.newStart + 1)
          : null
        : seg.newEnd - seg.newStart + 1;
    if (isEof && totalLen === 0) return null;

    const small = !isEof && (totalLen as number) <= SMALL_MAX;
    const isTop = seg.newStart === 1;

    let revealAll = r.all;
    if (totalLen !== null && r.top + r.bottom >= totalLen) revealAll = true;

    const topNums: number[] = [];
    const botNums: number[] = [];
    if (revealAll && totalLen !== null) {
      for (let n = seg.newStart; n < seg.newStart + totalLen; n++) topNums.push(n);
    } else if (!small) {
      const topShown = totalLen === null ? r.top : Math.min(r.top, totalLen);
      for (let i = 0; i < topShown; i++) topNums.push(seg.newStart + i);
      if (!isEof) {
        const end = seg.newEnd as number;
        const botShown = Math.min(r.bottom, (totalLen as number) - topShown);
        for (let i = botShown - 1; i >= 0; i--) botNums.push(end - i);
      }
    }

    const revealedCount = topNums.length + botNums.length;
    const hasMore = !revealAll && (totalLen === null ? true : revealedCount < totalLen);

    let controls: React.JSX.Element | null = null;
    if (hasMore) {
      if (small) {
        controls = (
          <div className="ocs-gap-controls" key={`ctl-${idx}`}>
            <button type="button" className="ocs-reveal" onClick={() => setAll(idx)}>
              Expand {totalLen} unchanged lines
            </button>
          </div>
        );
      } else {
        controls = (
          <div className="ocs-gap-controls" key={`ctl-${idx}`}>
            {!isEof ? (
              <button type="button" className="ocs-reveal" data-testid="ocs-gap-up" onClick={() => bump(idx, "bottom")}>
                Expand up
              </button>
            ) : null}
            {!isTop ? (
              <button type="button" className="ocs-reveal" data-testid="ocs-gap-down" onClick={() => bump(idx, "top")}>
                Expand down
              </button>
            ) : null}
            <button type="button" className="ocs-reveal" data-testid="ocs-gap-all" onClick={() => setAll(idx)}>
              Expand all
            </button>
          </div>
        );
      }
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
