import { useEffect, useState } from "react";
import type { DeviceFlowState } from "../shared/rpc.ts";
import { Button } from "./components/ui/button.tsx";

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
    return <div className="text-[13px] text-muted-foreground">Requesting a device code from GitHub…</div>;
  }

  if (state.status === "error") {
    return (
      <div className="flex flex-col gap-2">
        <div className="ocs-banner ocs-banner-error">{state.message}</div>
        <Button variant="secondary" size="sm" onClick={onRetry} className="self-start">
          Try again
        </Button>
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
    <div className="flex flex-col gap-2">
      <div className="text-[13px] text-muted-foreground">Enter this code at github.com/login/device:</div>
      <div className="ocs-usercode text-foreground" data-testid="ocs-user-code">
        {state.userCode}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" data-testid="ocs-copy-code" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          size="sm"
          data-testid="ocs-open-device"
          onClick={() => {
            void navigator.clipboard.writeText(state.userCode);
            onOpen();
          }}
        >
          Open github.com/login/device
        </Button>
      </div>
      <div className="text-[12px] text-muted-foreground ocs-tnum">
        Expires in {minutes}:{seconds}
      </div>
      <Button variant="ghost" size="sm" onClick={onCancel} className="self-start">
        Cancel
      </Button>
    </div>
  );
}
