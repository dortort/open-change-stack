import type * as React from "react";
import { EscapeLayerProvider } from "./escape-layer.tsx";
import { PortalContainerContext } from "./shadow-portal.tsx";
import { TooltipProvider } from "./ui/tooltip.tsx";

interface ProvidersProps {
  container: HTMLElement;
  children?: React.ReactNode;
}

export function Providers({ container, children }: ProvidersProps): React.JSX.Element {
  return (
    <PortalContainerContext.Provider value={container}>
      <EscapeLayerProvider>
        <TooltipProvider delayDuration={200} disableHoverableContent>
          {children}
        </TooltipProvider>
      </EscapeLayerProvider>
    </PortalContainerContext.Provider>
  );
}
