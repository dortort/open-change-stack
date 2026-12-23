import { createContext, useContext, useEffect, useMemo, useRef } from "react";

type CloseFn = () => void;

export interface EscapeLayerApi {
  register(close: CloseFn): () => void;
  closeTop(): boolean;
}

const EscapeLayerContext = createContext<EscapeLayerApi | null>(null);

export function EscapeLayerProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const stack = useRef<CloseFn[]>([]);
  const api = useMemo<EscapeLayerApi>(
    () => ({
      register(close) {
        stack.current.push(close);
        return () => {
          const i = stack.current.lastIndexOf(close);
          if (i >= 0) stack.current.splice(i, 1);
        };
      },
      closeTop() {
        const close = stack.current[stack.current.length - 1];
        if (!close) return false;
        close();
        return true;
      },
    }),
    [],
  );
  return <EscapeLayerContext.Provider value={api}>{children}</EscapeLayerContext.Provider>;
}

// Register a dismissable layer (e.g. a Radix popover) while it is open, so Escape closes it before the workspace.
export function useEscapeLayer(open: boolean, close: CloseFn): void {
  const api = useContext(EscapeLayerContext);
  useEffect(() => {
    if (!api || !open) return;
    return api.register(close);
  }, [api, open, close]);
}

export function useCloseTopEscapeLayer(): () => boolean {
  const api = useContext(EscapeLayerContext);
  return useMemo(() => () => (api ? api.closeTop() : false), [api]);
}
