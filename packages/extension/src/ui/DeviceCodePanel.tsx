import { useEffect, useState } from "react";
import type { DeviceFlowState } from "../shared/rpc.ts";

interface DeviceCodePanelProps {
  state: DeviceFlowState;
  onOpen: () => void;
  onCancel: () => void;
  onRetry: () => void;
}

export function DeviceCodePanel({ state, onOpen, onCancel, onRetry }: DeviceCodePanelProps): React.JSX.Element | null {
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (state.status === "requesting") {
    return <div style={{ fontSize: 13 }}>Requesting a device code from GitHub…</div>;
  }

  if (state.status === "error") {
    return (
      <div className="ocs-stack">
        <div className="ocs-banner ocs-banner-error">{state.message}</div>
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }

  if (state.status !== "awaiting_user") return null;

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(state.userCode);
    setCopied(true);
  };
  const remaining = Math.max(0, Math.ceil((state.expiresAt - now) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");

  return (
    <div className="ocs-stack">
      <div style={{ fontSize: 13 }}>Enter this code at github.com/login/device:</div>
      <div className="ocs-usercode" data-testid="ocs-user-code">
        {state.userCode}
      </div>
      <div className="ocs-row">
        <button type="button" className="btn" data-testid="ocs-copy-code" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-testid="ocs-open-device"
          onClick={() => {
            void navigator.clipboard.writeText(state.userCode);
            onOpen();
          }}
        >
          Open github.com/login/device
        </button>
      </div>
      <div style={{ fontSize: 12, color: "var(--ocs-text-muted)" }}>
        Expires in {minutes}:{seconds}
      </div>
      <button type="button" className="btn" onClick={onCancel} style={{ alignSelf: "flex-start" }}>
        Cancel
      </button>
    </div>
  );
}
