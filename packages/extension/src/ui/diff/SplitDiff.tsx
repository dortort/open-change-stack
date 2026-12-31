import type { ParsedLine } from "@open-changestack/schema";
import { memo, useMemo, useState } from "react";
import { toSplitRows } from "../../shared/split-rows.ts";
import { highlightToHtml } from "../highlight.ts";
import { isFocusLine } from "../model.ts";
import { ROW_CAP } from "./DiffRows.tsx";

interface SideProps {
  side: "del" | "add";
  line: ParsedLine | null;
  language: string | null;
  focus: boolean;
}

export const SplitSide = memo(function SplitSide({ side, line, language, focus }: SideProps): React.JSX.Element {
  const html = useMemo(() => (line === null ? "" : highlightToHtml(line.content, language)), [line, language]);
  if (line === null) {
    return (
      <div className="ocs-sside ocs-side-fill">
        <span className="ocs-snum" />
        <span className="ocs-smark" />
        <span className="ocs-scode" />
      </div>
    );
  }
  const marker = line.kind === "add" ? "+" : line.kind === "del" ? "-" : "";
  const kindClass = line.kind === "del" ? "ocs-side-del" : line.kind === "add" ? "ocs-side-add" : "";
  const no = side === "del" ? line.oldLine : line.newLine;
  return (
    <div className={`ocs-sside ${kindClass} ${focus ? "ocs-side-focus" : ""}`.trim()}>
      <span className="ocs-snum ocs-tnum">{no ?? ""}</span>
      <span className="ocs-smark">{marker}</span>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js escapes source before adding spans */}
      <span className="ocs-scode" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
});

export function SplitContextRow({
  oldNo,
  newNo,
  content,
  language,
}: {
  oldNo: number;
  newNo: number;
  content: string;
  language: string | null;
}): React.JSX.Element {
  const left: ParsedLine = {
    kind: "context",
    content,
    oldLine: oldNo,
    newLine: newNo,
    position: newNo,
    noNewlineAtEof: false,
  };
  return (
    <div className="ocs-srow">
      <SplitSide side="del" line={left} language={language} focus={false} />
      <SplitSide side="add" line={left} language={language} focus={false} />
    </div>
  );
}

interface SplitDiffProps {
  hunkId: string;
  lines: ParsedLine[];
  language: string | null;
  focus: ReadonlySet<number>;
  focusNewLines: number;
}

export function SplitDiff({ hunkId, lines, language, focus, focusNewLines }: SplitDiffProps): React.JSX.Element {
  const rows = useMemo(() => toSplitRows(lines), [lines]);
  const [expanded, setExpanded] = useState(false);
  const total = rows.length;
  const shownCount = expanded ? total : Math.min(total, ROW_CAP);
  const remaining = total - shownCount;

  return (
    <div className="ocs-srows">
      {rows.slice(0, shownCount).map((row, idx) => {
        const leftFocus = row.left !== null && isFocusLine(row.left, focus, focusNewLines);
        const rightFocus = row.right !== null && isFocusLine(row.right, focus, focusNewLines);
        const key = row.left?.position ?? row.right?.position ?? idx;
        return (
          <div className="ocs-srow" key={key}>
            <SplitSide side="del" line={row.left} language={language} focus={leftFocus} />
            <SplitSide side="add" line={row.right} language={language} focus={rightFocus} />
          </div>
        );
      })}
      {remaining > 0 ? (
        <button
          type="button"
          className="ocs-hunk-more ocs-reveal"
          data-testid={`ocs-hunk-more-${hunkId}`}
          onClick={() => setExpanded(true)}
        >
          Show {remaining} more lines
        </button>
      ) : null}
    </div>
  );
}
