import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { isLayerViewed } from "../shared/viewed.ts";
import { InlineText } from "./InlineText.tsx";
import type { DisplayCohort, DisplayLayer } from "./model.ts";

interface LayerRailProps {
  cohorts: DisplayCohort[];
  layers: DisplayLayer[];
  activeLayerId: string | null;
  viewed: ReadonlySet<string>;
  onSelectLayer: (id: string) => void;
  onToggleLayerViewed: (id: string) => void;
}

function RiskRow({ layer }: { layer: DisplayLayer }): React.JSX.Element | null {
  if (layer.isGenerated) {
    return <span className="text-[12px] text-muted-foreground">not analyzed</span>;
  }
  if (layer.risk === "low") return null;
  const word = layer.risk === "high" ? "High" : "Medium";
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

export function LayerRail({
  cohorts,
  layers,
  activeLayerId,
  viewed,
  onSelectLayer,
  onToggleLayerViewed,
}: LayerRailProps): React.JSX.Element {
  const reviewedCount = layers.filter((l) =>
    isLayerViewed(
      l.hunks.map((h) => h.hunkId),
      viewed,
    ),
  ).length;
  const total = layers.length;
  const pct = total === 0 ? 0 : Math.round((reviewedCount / total) * 100);

  return (
    <div className="ocs-rail" data-testid="ocs-rail">
      <div className="ocs-rail-list">
        {cohorts.map((cohort) => (
          <div key={`${cohort.order}-${cohort.title}`}>
            <div className="ocs-cohort-head">
              <InlineText text={cohort.title} links={false} />
            </div>
            <div className="ocs-cohort-layers">
              {cohort.layers.map((layer) => {
                const layerViewed = isLayerViewed(
                  layer.hunks.map((h) => h.hunkId),
                  viewed,
                );
                const active = activeLayerId === layer.id;
                const deps = layer.dependsOn ?? [];
                return (
                  <div key={layer.id} className="ocs-layer-row" data-active={active ? "1" : undefined}>
                    <CheckboxPrimitive.Root
                      className="ocs-node ocs-focus"
                      data-testid={`ocs-layer-check-${layer.id}`}
                      data-reviewed={layerViewed ? "1" : undefined}
                      data-active={active ? "1" : undefined}
                      checked={layerViewed}
                      onClick={(e) => e.stopPropagation()}
                      onCheckedChange={() => onToggleLayerViewed(layer.id)}
                      aria-label={`Mark layer ${layer.title} reviewed`}
                    >
                      <span className="ocs-node-num">{layer.order}</span>
                      <CheckboxPrimitive.Indicator className="ocs-node-check" forceMount>
                        <Check className="size-3" strokeWidth={3} />
                      </CheckboxPrimitive.Indicator>
                    </CheckboxPrimitive.Root>
                    <div className="ocs-layer-body">
                      <button
                        type="button"
                        className="ocs-layer-select ocs-focus flex flex-col gap-1"
                        data-testid={`ocs-layer-${layer.id}`}
                        onClick={() => onSelectLayer(layer.id)}
                      >
                        <span
                          className="ocs-layer-name text-[14px] font-medium leading-tight text-foreground"
                          title={`${layer.order}. ${layer.title}`}
                        >
                          {layer.order}. <InlineText text={layer.title} links={false} />
                        </span>
                        <RiskRow layer={layer} />
                      </button>
                      <span className="ocs-layer-stats ocs-tnum" data-testid={`ocs-layer-stats-${layer.id}`}>
                        {statsLine(layer.stats)}
                      </span>
                      {deps.length > 0 ? (
                        <div className="ocs-layer-deps">
                          {deps.map((dep) => (
                            <button
                              key={dep.id}
                              type="button"
                              className="ocs-chip ocs-focus"
                              title={dep.title}
                              data-testid={`ocs-layer-dep-${layer.id}-${dep.id}`}
                              onClick={() => onSelectLayer(dep.id)}
                            >
                              Layer {dep.order}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="ocs-rail-footer">
        <span>
          <strong data-testid="ocs-progress" className="ocs-tnum font-semibold text-foreground">
            {reviewedCount}
          </strong>{" "}
          of <span className="ocs-tnum">{total}</span> layers reviewed
        </span>
        <div className="ocs-meter">
          <div className="ocs-meter-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
