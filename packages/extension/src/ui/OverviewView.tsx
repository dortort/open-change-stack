import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import { Fragment } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components/ui/tooltip.tsx";
import { InlineText } from "./InlineText.tsx";
import type { DisplayLayer } from "./model.ts";

interface OverviewViewProps {
  artifact: ChangeStackArtifactV1;
  layers: DisplayLayer[];
  onOpenLayer: (id: string) => void;
}

function RiskTag({ layer }: { layer: DisplayLayer }): React.JSX.Element | null {
  if (layer.isGenerated) return <span className="text-[12px] text-muted-foreground">not analyzed</span>;
  if (layer.risk === "low") return null;
  const word = layer.risk === "high" ? "High risk" : "Medium risk";
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
      <span className="ocs-risk-dot" data-risk={layer.risk} />
      {word}
    </span>
  );
}

function BlastList({ items, separator }: { items: string[]; separator: string }): React.JSX.Element {
  if (items.length === 0) return <>none</>;
  const nodes: React.JSX.Element[] = [];
  let offset = 0;
  for (const item of items) {
    const first = nodes.length === 0;
    const key = `${offset}:${item}`;
    offset += item.length + 1;
    nodes.push(
      <Fragment key={key}>
        {first ? null : separator}
        <InlineText text={item} />
      </Fragment>,
    );
  }
  return <>{nodes}</>;
}

export function OverviewView({ artifact, layers, onOpenLayer }: OverviewViewProps): React.JSX.Element {
  const { overview, snapshot, findings } = artifact;
  const counts = [
    { label: "critical", n: findings.filter((f) => f.severity === "critical").length, risk: "high" as const },
    { label: "major", n: findings.filter((f) => f.severity === "major").length, risk: "medium" as const },
    { label: "minor", n: findings.filter((f) => f.severity === "minor").length, risk: "low" as const },
  ];
  const firstLayer = layers[0];

  return (
    <div data-testid="ocs-overview" className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <h2 className="text-[20px] font-semibold leading-tight text-foreground">
          <InlineText text={overview.headline} />
        </h2>
        <div className="flex items-center gap-4">
          <span className="text-[12px] font-medium text-muted-foreground">Findings</span>
          {counts.map((c) => (
            <span key={c.label} className="inline-flex items-baseline gap-1.5 text-[13px]">
              <strong
                className="ocs-tnum font-semibold"
                style={{
                  color:
                    c.n === 0
                      ? "var(--muted-foreground)"
                      : c.risk === "low"
                        ? undefined
                        : `var(--risk-${c.risk === "high" ? "high" : "med"}-fg)`,
                }}
              >
                {c.n}
              </strong>
              <span className="text-muted-foreground">{c.label}</span>
            </span>
          ))}
        </div>
        <p className="max-w-[72ch] text-[14px] leading-relaxed text-foreground">
          <InlineText text={overview.narrative} />
        </p>
        {firstLayer ? (
          <div>
            <button
              type="button"
              className="ocs-focus inline-flex h-8 items-center rounded-[var(--radius-control)] bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-primary/90"
              data-testid="ocs-overview-start"
              onClick={() => onOpenLayer(firstLayer.id)}
            >
              Start with layer 1
            </button>
          </div>
        ) : null}
      </div>

      <section className="flex flex-col">
        <h3 className="mb-1 text-[13px] font-semibold text-foreground">In this stack</h3>
        {layers.map((layer) => (
          <button
            key={layer.id}
            type="button"
            className="ocs-focus flex w-full items-baseline gap-3 border-b border-border py-2.5 text-left hover:bg-muted"
            data-testid={`ocs-overview-layer-${layer.id}`}
            onClick={() => onOpenLayer(layer.id)}
          >
            <span className="ocs-tnum w-5 shrink-0 text-[13px] text-muted-foreground">{layer.order}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-medium text-foreground">
                <InlineText text={layer.title} />
              </span>
              <span className="block truncate text-[13px] text-muted-foreground">
                <InlineText text={layer.rationale.split("\n")[0] ?? ""} />
              </span>
            </span>
            <RiskTag layer={layer} />
            <span className="ocs-tnum shrink-0 text-[12px] text-muted-foreground">
              {layer.hunks.length} {layer.hunks.length === 1 ? "hunk" : "hunks"}
            </span>
          </button>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">Blast radius</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[14px]">
          <dt className="text-[13px] text-muted-foreground">Affected modules</dt>
          <dd className="text-foreground">
            <BlastList items={overview.blast_radius.affected_modules} separator=", " />
          </dd>
          <dt className="text-[13px] text-muted-foreground">Upstream callers</dt>
          <dd className="text-foreground">
            <BlastList items={overview.blast_radius.upstream_callers} separator=", " />
          </dd>
          <dt className="text-[13px] text-muted-foreground">Breaking risks</dt>
          <dd className="text-foreground">
            <BlastList items={overview.blast_radius.breaking_risks} separator="; " />
          </dd>
        </dl>
      </section>

      <Tooltip>
        <TooltipTrigger className="ocs-focus self-start rounded-[4px] font-mono text-[12px] text-muted-foreground">
          Analysed at {snapshot.head_sha.slice(0, 7)}
        </TooltipTrigger>
        <TooltipContent className="font-mono" data-testid="ocs-sha-tooltip">
          {snapshot.head_sha}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
