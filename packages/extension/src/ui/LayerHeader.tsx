import { useContext } from "react";
import { InlineText } from "./InlineText.tsx";
import { type DisplayLayer, statsLine } from "./model.ts";
import { WorkspaceActionsContext } from "./workspace-context.tsx";

interface LayerHeaderProps {
  layer: DisplayLayer;
}

export function LayerHeader({ layer }: LayerHeaderProps): React.JSX.Element {
  const actions = useContext(WorkspaceActionsContext);
  const deps = layer.dependsOn ?? [];
  return (
    <>
      <h2 className="ocs-layer-title" data-testid="ocs-layer-title">
        <InlineText text={layer.title} />
      </h2>
      {deps.length > 0 ? (
        <div className="ocs-layer-depends" data-testid="ocs-layer-depends">
          <span className="text-[12px] text-muted-foreground">Depends on</span>
          {deps.map((dep) => (
            <button
              key={dep.id}
              type="button"
              className="ocs-chip ocs-focus"
              title={dep.title}
              data-testid={`ocs-header-dep-${layer.id}-${dep.id}`}
              onClick={() => actions?.openLayer(dep.id)}
            >
              Layer {dep.order}
            </button>
          ))}
        </div>
      ) : null}
      <div className="ocs-layer-stats-row ocs-tnum text-[12px] text-muted-foreground">{statsLine(layer.stats)}</div>
      <p className="ocs-rationale">
        <InlineText text={layer.rationale} />
      </p>
    </>
  );
}
