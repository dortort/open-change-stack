import { InlineText } from "./InlineText.tsx";
import type { DisplayLayer } from "./model.ts";

interface LayerHeaderProps {
  layer: DisplayLayer;
}

export function LayerHeader({ layer }: LayerHeaderProps): React.JSX.Element {
  return (
    <>
      <h2 className="ocs-layer-title" data-testid="ocs-layer-title">
        <InlineText text={layer.title} />
      </h2>
      <p className="ocs-rationale">
        <InlineText text={layer.rationale} />
      </p>
    </>
  );
}
