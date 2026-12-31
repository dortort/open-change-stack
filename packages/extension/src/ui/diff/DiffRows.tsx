import type { ParsedLine } from "@open-changestack/schema";
import { memo, useMemo, useState } from "react";
import { highlightToHtml } from "../highlight.ts";
import { isFocusLine } from "../model.ts";

export const ROW_CAP = 500;

export interface UnifiedRowProps {
  kind: "context" | "add" | "del";
  oldNo: number | null;
  newNo: number | null;
  content: string;
  language: string | null;
  focus?: boolean;
}

export const UnifiedRow = memo(function UnifiedRow({
  kind,
  oldNo,
  newNo,
  content,
  language,
  focus,
}: UnifiedRowProps): React.JSX.Element {
  const marker = kind === "add" ? "+" : kind === "del" ? "-" : "";
  const kindClass = kind === "add" ? "ocs-row-add" : kind === "del" ? "ocs-row-del" : "";
  const html = useMemo(() => highlightToHtml(content, language), [content, language]);
  return (
    <div className={`ocs-urow ${kindClass} ${focus ? "ocs-row-focus" : ""}`.trim()}>
      <span className="ocs-unum ocs-tnum">{kind === "add" ? "" : (oldNo ?? "")}</span>
      <span className="ocs-unum ocs-tnum">{kind === "del" ? "" : (newNo ?? "")}</span>
      <span className="ocs-umark">{marker}</span>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js escapes source before adding spans */}
      <span className="ocs-ucode" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
});

interface DiffRowsProps {
  hunkId: string;
  lines: ParsedLine[];
  language: string | null;
  focus: ReadonlySet<number>;
  focusNewLines: number;
}

export function DiffRows({ hunkId, lines, language, focus, focusNewLines }: DiffRowsProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const total = lines.length;
  const shownCount = expanded ? total : Math.min(total, ROW_CAP);
  const shown = lines.slice(0, shownCount);
  const remaining = total - shownCount;

  return (
    <div className="ocs-urows">
      {shown.map((line) => (
        <UnifiedRow
          key={line.position}
          kind={line.kind}
          oldNo={line.oldLine}
          newNo={line.newLine}
          content={line.content}
          language={language}
          focus={isFocusLine(line, focus, focusNewLines)}
        />
      ))}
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
