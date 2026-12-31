import type { Finding } from "@open-changestack/schema";
import { Button } from "./components/ui/button.tsx";
import { InlineText } from "./InlineText.tsx";
import type { DisplayLayer } from "./model.ts";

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
  scope: "layer" | "pr";
  layers: DisplayLayer[];
  selectedFindingId: string | null;
  onQueue: (finding: Finding) => void;
  onOpenLayer: (layerId: string, hunkId: string | null) => void;
  resolveTarget: (finding: Finding) => { layerId: string; hunkId: string | null };
}

export function FindingsPanel({
  findings,
  scope,
  layers,
  selectedFindingId,
  onQueue,
  onOpenLayer,
  resolveTarget,
}: FindingsPanelProps): React.JSX.Element {
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-semibold text-foreground">Findings</h3>
      {findings.length === 0 ? (
        <div data-testid="ocs-no-findings" className="text-[13px] text-muted-foreground">
          {scope === "pr" ? "No findings in this pull request." : "No findings for this layer."}
        </div>
      ) : (
        <div className="-mx-1 flex flex-col">
          {findings.map((finding) => {
            const target = resolveTarget(finding);
            const layer = layers.find((l) => l.id === target.layerId);
            return (
              <div
                key={finding.id}
                className="ocs-finding"
                data-testid={`ocs-finding-${finding.id}`}
                data-severity={finding.severity}
                data-selected={selectedFindingId === finding.id ? "1" : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className="shrink-0 text-[12px] font-medium"
                    style={{ color: SEVERITY_COLOR[finding.severity] }}
                  >
                    {SEVERITY_WORD[finding.severity]}
                  </span>
                  <span className="flex min-w-0 flex-1 items-start justify-end gap-2">
                    {scope === "pr" && layer ? (
                      <button
                        type="button"
                        className="ocs-chip ocs-focus shrink-0"
                        data-testid={`ocs-finding-layer-${finding.id}`}
                        onClick={() => onOpenLayer(target.layerId, target.hunkId)}
                      >
                        Layer {layer.order}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="ocs-finding-loc ocs-focus ocs-tnum min-w-0 font-mono text-[12px] text-muted-foreground"
                      data-testid={`ocs-finding-loc-${finding.id}`}
                      onClick={() => onOpenLayer(target.layerId, target.hunkId)}
                    >
                      {finding.location.file}:{finding.location.start_line}
                    </button>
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
            );
          })}
        </div>
      )}
    </div>
  );
}
