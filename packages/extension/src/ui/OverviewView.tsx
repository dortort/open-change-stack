import type { ChangeStackArtifactV1 } from "@open-changestack/schema";

const RISK_PILL: Record<"low" | "medium" | "high", string> = {
  low: "pill-low",
  medium: "pill-medium",
  high: "pill-high",
};

interface OverviewViewProps {
  artifact: ChangeStackArtifactV1;
}

function list(items: string[], join: string): string {
  return items.length > 0 ? items.join(join) : "none";
}

export function OverviewView({ artifact }: OverviewViewProps): React.JSX.Element {
  const { overview, snapshot, findings, layers } = artifact;
  const critical = findings.filter((f) => f.severity === "critical").length;
  const major = findings.filter((f) => f.severity === "major").length;
  const minor = findings.filter((f) => f.severity === "minor").length;

  return (
    <div data-testid="ocs-overview">
      <h2 className="ocs-layer-title">{overview.headline}</h2>
      <div className="ocs-row" style={{ gap: 10, marginBottom: 10 }}>
        <span className={`pill ${RISK_PILL[overview.risk_level]}`}>risk: {overview.risk_level}</span>
        <span className="pill pill-muted">
          {critical} critical · {major} major · {minor} minor
        </span>
        <span className="pill pill-muted">{layers.length} layers</span>
        <span className="pill pill-muted">snapshot {snapshot.head_sha.slice(0, 7)}</span>
      </div>
      <p style={{ marginTop: 0 }}>{overview.narrative}</p>
      <h3 style={{ fontSize: 14, marginBottom: 6 }}>Blast radius</h3>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
        <li>Affected modules: {list(overview.blast_radius.affected_modules, ", ")}</li>
        <li>Upstream callers: {list(overview.blast_radius.upstream_callers, ", ")}</li>
        <li>Breaking risks: {list(overview.blast_radius.breaking_risks, "; ")}</li>
      </ul>
    </div>
  );
}
