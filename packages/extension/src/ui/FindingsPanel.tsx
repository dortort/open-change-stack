import type { Finding } from "@open-changestack/schema";
import { Button } from "./components/ui/button.tsx";
import { InlineText } from "./InlineText.tsx";

const SEVERITY_WORD: Record<Finding["severity"], string> = {
  critical: "Critical",
  major: "Major",
  minor: "Minor",
};

const SEVERITY_COLOR: Record<Finding["severity"], string | undefined> = {
  critical: "var(--risk-high-fg)",
  major: "var(--risk-med-fg)",
  minor: undefined,
};

interface FindingsPanelProps {
  findings: Finding[];
  selectedFindingId: string | null;
  onQueue: (finding: Finding) => void;
}

export function FindingsPanel({ findings, selectedFindingId, onQueue }: FindingsPanelProps): React.JSX.Element {
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-semibold text-foreground">Findings</h3>
      {findings.length === 0 ? (
        <div data-testid="ocs-no-findings" className="text-[13px] text-muted-foreground">
          No findings for this layer.
        </div>
      ) : (
        <div className="-mx-1 flex flex-col">
          {findings.map((finding) => (
            <div
              key={finding.id}
              className="ocs-finding"
              data-testid={`ocs-finding-${finding.id}`}
              data-severity={finding.severity}
              data-selected={selectedFindingId === finding.id ? "1" : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium" style={{ color: SEVERITY_COLOR[finding.severity] }}>
                  {SEVERITY_WORD[finding.severity]}
                </span>
                <span className="ocs-tnum font-mono text-[12px] text-muted-foreground">
                  {finding.location.file}:{finding.location.start_line}
                </span>
              </div>
              <div className="mt-1 text-[14px] font-semibold text-foreground">
                <InlineText text={finding.title} />
              </div>
              <div className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                <InlineText text={finding.explanation} />
              </div>
              {finding.suggestion_code ? <pre className="ocs-code-block mt-2">{finding.suggestion_code}</pre> : null}
              <Button
                variant="secondary"
                size="sm"
                className="mt-2"
                data-testid={`ocs-queue-${finding.id}`}
                onClick={() => onQueue(finding)}
              >
                Queue suggestion
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
