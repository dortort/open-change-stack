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
              <InlineText text={cohort.title} />
            </div>
            <div className="ocs-cohort-layers">
              {cohort.layers.map((layer) => {
                const layerViewed = isLayerViewed(
                  layer.hunks.map((h) => h.hunkId),
                  viewed,
                );
                const active = activeLayerId === layer.id;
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
                    <button
                      type="button"
                      className="ocs-layer-select ocs-focus flex flex-col gap-1"
                      data-testid={`ocs-layer-${layer.id}`}
                      onClick={() => onSelectLayer(layer.id)}
                    >
                      <span className="text-[14px] font-medium leading-tight text-foreground">
                        <InlineText text={layer.title} />
                      </span>
                      <RiskRow layer={layer} />
                    </button>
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
