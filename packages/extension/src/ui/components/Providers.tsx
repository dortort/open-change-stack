import type * as React from "react";
import { PortalContainerContext } from "./shadow-portal.tsx";
import { TooltipProvider } from "./ui/tooltip.tsx";

interface ProvidersProps {
  container: HTMLElement;
  children?: React.ReactNode;
}

export function Providers({ container, children }: ProvidersProps): React.JSX.Element {
  return (
    <PortalContainerContext.Provider value={container}>
      <TooltipProvider delayDuration={200} disableHoverableContent>
        {children}
      </TooltipProvider>
    </PortalContainerContext.Provider>
  );
}
