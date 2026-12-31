import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import { Fragment, useState } from "react";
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

function statsLine(stats: DisplayLayer["stats"]): string {
  const files = `${stats.files} ${stats.files === 1 ? "file" : "files"}`;
  return `${files} · +${stats.additions} −${stats.deletions}`;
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

function renderNarrative(text: string): React.JSX.Element[] {
  const out: React.JSX.Element[] = [];
  let seq = 0;
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split("\n").map((l) => l.replace(/\r$/, ""));
    let i = 0;
    while (i < lines.length) {
      const trimmed = lines[i]?.trimStart() ?? "";
      if (trimmed.startsWith("• ")) {
        const items: string[] = [];
        while (i < lines.length) {
          const t = lines[i]?.trimStart() ?? "";
          if (!t.startsWith("• ")) break;
          items.push(t.slice(2));
          i++;
        }
        out.push(
          <ul key={`n${seq++}`} className="ocs-overview-bullets">
            {items.map((it) => (
              <li key={`${seq}:${it}`}>
                <InlineText text={it} />
              </li>
            ))}
          </ul>,
        );
      } else {
        const para: string[] = [];
        while (i < lines.length) {
          const t = lines[i]?.trimStart() ?? "";
          if (t.startsWith("• ")) break;
          if ((lines[i] ?? "").trim() !== "") para.push(lines[i] as string);
          i++;
        }
        if (para.length > 0) {
          out.push(
            <p key={`n${seq++}`} className="max-w-[72ch] text-[14px] leading-relaxed text-foreground">
              <InlineText text={para.join("\n")} />
            </p>,
          );
        }
      }
    }
  }
  return out;
}

function stripTruncatedBullets(narrative: string, keyPoints: string[]): string {
  const covered = (text: string): boolean => keyPoints.some((p) => p === text || p.startsWith(text));
  const lines = narrative.split("\n");
  let end = lines.length;
  while (end > 0) {
    const trimmed = (lines[end - 1] ?? "").trimStart();
    if (trimmed === "") {
      end--;
      continue;
    }
    if (trimmed.startsWith("• ")) {
      const text = trimmed.slice(2).trim().replace(/…$/, "").trimEnd();
      if (text.length > 0 && covered(text)) {
        end--;
        continue;
      }
    }
    break;
  }
  return lines.slice(0, end).join("\n");
}

function NarrativeFallback({ narrative }: { narrative: string }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const clamp = narrative.length > 600;
  return (
    <div className="flex flex-col gap-2">
      <div className={clamp && !expanded ? "ocs-clamp-6" : undefined}>{renderNarrative(narrative)}</div>
      {clamp ? (
        <button
          type="button"
          className="ocs-more ocs-focus self-start"
          data-testid="ocs-overview-narrative-toggle"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      ) : null}
    </div>
  );
}

function OverviewRow({
  layer,
  onOpenLayer,
}: {
  layer: DisplayLayer;
  onOpenLayer: (id: string) => void;
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const deps = layer.dependsOn ?? [];
  const clampRationale = layer.rationale.length > 160;
  return (
    <div className="ocs-overview-row" data-testid={`ocs-overview-row-${layer.id}`}>
      <button
        type="button"
        className="ocs-overview-primary ocs-focus"
        data-testid={`ocs-overview-layer-${layer.id}`}
        onClick={() => onOpenLayer(layer.id)}
      >
        <span className="ocs-tnum w-5 shrink-0 text-[13px] text-muted-foreground">{layer.order}</span>
        <span className="min-w-0 flex-1 text-[14px] font-medium text-foreground">
          <InlineText text={layer.title} links={false} />
        </span>
        <RiskTag layer={layer} />
      </button>
      <div className="ocs-overview-stats ocs-tnum text-[12px] text-muted-foreground">{statsLine(layer.stats)}</div>
      {deps.length > 0 ? (
        <div className="ocs-overview-deps flex flex-wrap gap-1.5">
          {deps.map((dep) => (
            <button
              key={dep.id}
              type="button"
              className="ocs-chip ocs-focus"
              title={dep.title}
              data-testid={`ocs-overview-dep-${layer.id}-${dep.id}`}
              onClick={() => onOpenLayer(dep.id)}
            >
              Layer {dep.order}
            </button>
          ))}
        </div>
      ) : null}
      <div
        className={
          clampRationale && !expanded
            ? "ocs-clamp-3 text-[13px] text-muted-foreground"
            : "text-[13px] text-muted-foreground"
        }
      >
        <InlineText text={layer.rationale} />
      </div>
      {clampRationale ? (
        <button
          type="button"
          className="ocs-more ocs-focus self-start"
          data-testid={`ocs-overview-layer-more-${layer.id}`}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      ) : null}
    </div>
  );
}

export function OverviewView({ artifact, layers, onOpenLayer }: OverviewViewProps): React.JSX.Element {
  const { overview, snapshot, findings } = artifact;
  const counts = [
    { label: "critical", n: findings.filter((f) => f.severity === "critical").length, risk: "high" as const },
    { label: "major", n: findings.filter((f) => f.severity === "major").length, risk: "medium" as const },
    { label: "minor", n: findings.filter((f) => f.severity === "minor").length, risk: "low" as const },
  ];
  const firstLayer = layers[0];
  const keyPoints = overview.key_points ?? [];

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
        {overview.summary ? (
          <p data-testid="ocs-overview-summary" className="max-w-[72ch] text-[14px] leading-relaxed text-foreground">
            <InlineText text={overview.summary} />
          </p>
        ) : (
          <NarrativeFallback
            narrative={keyPoints.length > 0 ? stripTruncatedBullets(overview.narrative, keyPoints) : overview.narrative}
          />
        )}
        {keyPoints.length > 0 ? (
          <ul data-testid="ocs-overview-key-points" className="ocs-overview-bullets">
            {keyPoints.map((point, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: key point order is stable
              <li key={i}>
                <InlineText text={point} />
              </li>
            ))}
          </ul>
        ) : null}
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

      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">In this stack</h3>
        {layers.map((layer) => (
          <OverviewRow key={layer.id} layer={layer} onOpenLayer={onOpenLayer} />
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
