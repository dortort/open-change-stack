import type { Finding } from "@open-changestack/schema";
import { hunkContains } from "../shared/hydrate.ts";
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
}

function locationHunkId(layer: DisplayLayer | undefined, finding: Finding): string | null {
  if (!layer) return null;
  const loc = finding.location;
  for (const dh of layer.hunks) {
    if (dh.hunk && dh.hunk.path === loc.file && hunkContains(dh.hunk, loc.side, loc.start_line)) {
      return dh.hunkId;
    }
  }
  return null;
}

export function FindingsPanel({
  findings,
  scope,
  layers,
  selectedFindingId,
  onQueue,
  onOpenLayer,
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
            const layer = layers.find((l) => l.id === finding.layer_id);
            const hunkId = locationHunkId(layer, finding);
            return (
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
                  <span className="flex items-center gap-2">
                    {scope === "pr" && layer ? (
                      <button
                        type="button"
                        className="ocs-chip ocs-focus"
                        data-testid={`ocs-finding-layer-${finding.id}`}
                        onClick={() => onOpenLayer(finding.layer_id, hunkId)}
                      >
                        Layer {layer.order}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="ocs-finding-loc ocs-focus ocs-tnum font-mono text-[12px] text-muted-foreground"
                      data-testid={`ocs-finding-loc-${finding.id}`}
                      onClick={() => onOpenLayer(finding.layer_id, hunkId)}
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
