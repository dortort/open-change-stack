import type { Finding } from "@open-changestack/schema";

const SEVERITY_PILL: Record<Finding["severity"], string> = {
  critical: "pill-high",
  major: "pill-medium",
  minor: "pill-low",
};

interface FindingsPanelProps {
  findings: Finding[];
  draftCount: number;
  selectedFindingId: string | null;
  onQueue: (finding: Finding) => void;
}

export function FindingsPanel({
  findings,
  draftCount,
  selectedFindingId,
  onQueue,
}: FindingsPanelProps): React.JSX.Element {
  return (
    <>
      <div className="ocs-panel-head">
        <strong style={{ fontSize: 13 }}>Context &amp; Findings</strong>
        <span className="pill pill-accent" data-testid="ocs-draft-count">
          Drafts: {draftCount}
        </span>
      </div>
      {findings.length === 0 ? (
        <div data-testid="ocs-no-findings" style={{ color: "var(--ocs-text-muted)", fontSize: 12.5 }}>
          No AI findings for this layer.
        </div>
      ) : (
        findings.map((finding) => (
          <div
            key={finding.id}
            className="ocs-finding"
            data-testid={`ocs-finding-${finding.id}`}
            style={selectedFindingId === finding.id ? { borderColor: "var(--ocs-accent)" } : undefined}
          >
            <div className="ocs-row" style={{ justifyContent: "space-between" }}>
              <span className={`pill ${SEVERITY_PILL[finding.severity]}`}>{finding.severity}</span>
              <span style={{ fontSize: 11, color: "var(--ocs-text-muted)" }}>
                {finding.location.file}:{finding.location.start_line}
              </span>
            </div>
            <div className="ocs-finding-title">{finding.title}</div>
            <div style={{ fontSize: 12.5, color: "var(--ocs-text-muted)" }}>{finding.explanation}</div>
            {finding.suggestion_code ? (
              <pre className="ocs-code-block" style={{ marginTop: 6 }}>
                {finding.suggestion_code}
              </pre>
            ) : null}
            <button
              type="button"
              className="btn"
              style={{ marginTop: 6, fontSize: 12 }}
              data-testid={`ocs-queue-${finding.id}`}
              onClick={() => onQueue(finding)}
            >
              Queue GitHub Suggestion
            </button>
          </div>
        ))
      )}
    </>
  );
}
