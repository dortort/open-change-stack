import { isLayerViewed } from "../shared/viewed.ts";
import type { DisplayCohort, DisplayLayer } from "./model.ts";

const RISK_PILL: Record<DisplayLayer["risk"], string> = {
  low: "pill-low",
  medium: "pill-medium",
  high: "pill-high",
};

interface LayerRailProps {
  cohorts: DisplayCohort[];
  layers: DisplayLayer[];
  activeLayerId: string | null;
  viewed: ReadonlySet<string>;
  onSelectLayer: (id: string) => void;
  onToggleLayerViewed: (id: string) => void;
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
      {cohorts.map((cohort) => (
        <div key={`${cohort.order}-${cohort.title}`}>
          <div className="ocs-cohort-head">
            Cohort {cohort.order} · {cohort.title}
          </div>
          {cohort.layers.map((layer) => {
            const layerViewed = isLayerViewed(
              layer.hunks.map((h) => h.hunkId),
              viewed,
            );
            return (
              <button
                key={layer.id}
                type="button"
                className="ocs-layer-btn"
                data-testid={`ocs-layer-${layer.id}`}
                data-active={activeLayerId === layer.id ? "1" : undefined}
                onClick={() => onSelectLayer(layer.id)}
              >
                <input
                  type="checkbox"
                  checked={layerViewed}
                  data-testid={`ocs-layer-check-${layer.id}`}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => onToggleLayerViewed(layer.id)}
                />
                <span className="ocs-layer-label">
                  <strong>{layer.order}.</strong> {layer.title}
                  <br />
                  {layer.isGenerated ? (
                    <span className="pill pill-muted" style={{ marginTop: 3, fontSize: 10.5 }}>
                      not analyzed
                    </span>
                  ) : (
                    <span className={`pill ${RISK_PILL[layer.risk]}`} style={{ marginTop: 3, fontSize: 10.5 }}>
                      {layer.risk}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="ocs-rail-footer">
        Reviewed:{" "}
        <strong data-testid="ocs-progress">
          {reviewedCount}/{total}
        </strong>{" "}
        layers
        <div className="ocs-meter">
          <div className="ocs-meter-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
