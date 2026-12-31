import { type RefObject, useEffect, useRef } from "react";

interface OverlayProps {
  testId: string;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}

export function Overlay({ testId, onClose, className, children }: OverlayProps): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop dismisses on outside click; Esc also closes via the global shortcut
    <div
      className="ocs-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={className ? `ocs-overlay-card ${className}` : "ocs-overlay-card"} data-testid={testId}>
        {children}
      </div>
    </div>
  );
}

export function useAutoFocus<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}
