import { useCallback, useEffect, useRef, useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import type { AuthScope, DeviceFlowState } from "../shared/rpc.ts";
import { CONFIG_KEY } from "../shared/storage-keys.ts";
import { Button } from "./components/ui/button.tsx";
import { DeviceCodePanel } from "./DeviceCodePanel.tsx";

interface SignInProps {
  onSignedIn: () => void;
  showTokenHint?: boolean;
}

export function SignIn({ onSignedIn, showTokenHint = true }: SignInProps): React.JSX.Element {
  const [state, setState] = useState<DeviceFlowState>({ status: "idle" });
  const [scope, setScope] = useState<AuthScope>("repo");
  const [available, setAvailable] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = (): void => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const apply = (next: DeviceFlowState): void => {
    setState(next);
    if (next.status === "signed_in") {
      stopPolling();
      onSignedIn();
    } else if (next.status === "error" || next.status === "idle") {
      stopPolling();
    }
  };

  const startPolling = (): void => {
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      const res = await rpc({ type: "auth.deviceFlow.state" });
      if (res.ok) apply(res.data);
    }, 2000);
  };

  const refreshConfig = useCallback(async (): Promise<void> => {
    const config = await rpc({ type: "config.get" });
    if (config.ok) {
      setScope(config.data.scope);
      setAvailable(config.data.deviceFlowAvailable);
    }
  }, []);

  useEffect(() => {
    const onChanged = typeof chrome !== "undefined" ? chrome.storage?.onChanged : undefined;
    if (!onChanged) return;
    const listener = (changes: Record<string, unknown>, area: string): void => {
      if (area === "local" && CONFIG_KEY in changes) void refreshConfig();
    };
    onChanged.addListener(listener);
    return () => onChanged.removeListener(listener);
  }, [refreshConfig]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on mount; polling helpers are stable for this component instance
  useEffect(() => {
    (async () => {
      const config = await rpc({ type: "config.get" });
      if (config.ok) {
        setScope(config.data.scope);
        setAvailable(config.data.deviceFlowAvailable);
      }
      const current = await rpc({ type: "auth.deviceFlow.state" });
      if (current.ok && (current.data.status === "awaiting_user" || current.data.status === "requesting")) {
        apply(current.data);
        startPolling();
      }
    })();
    return stopPolling;
  }, []);

  const start = async (): Promise<void> => {
    let effectiveScope = scope;
    const config = await rpc({ type: "config.get" });
    if (config.ok) {
      effectiveScope = config.data.scope;
      setScope(config.data.scope);
      setAvailable(config.data.deviceFlowAvailable);
    }
    const res = await rpc({ type: "auth.deviceFlow.start", scope: effectiveScope });
    if (res.ok) {
      apply(res.data);
      if (res.data.status === "awaiting_user" || res.data.status === "requesting") startPolling();
    }
  };

  const open = (): void => {
    void rpc({ type: "auth.deviceFlow.open" });
  };

  const cancel = async (): Promise<void> => {
    const res = await rpc({ type: "auth.deviceFlow.cancel" });
    if (res.ok) apply(res.data);
  };

  const pending = state.status === "awaiting_user" || state.status === "requesting";

  useEffect(() => {
    if (!pending) return;
    if (typeof chrome === "undefined" || !chrome.runtime?.connect) return;
    const port = chrome.runtime.connect({ name: "ocs-device-flow" });
    port.postMessage({ ping: 1 });
    const timer = setInterval(() => port.postMessage({ ping: 1 }), 10_000);
    return () => {
      clearInterval(timer);
      port.disconnect();
    };
  }, [pending]);

  const inFlow = pending || state.status === "error";

  return (
    <div className="flex flex-col gap-2" data-testid="ocs-signin">
      {inFlow ? (
        <DeviceCodePanel state={state} onOpen={open} onCancel={cancel} onRetry={start} />
      ) : (
        <>
          <Button onClick={start} disabled={!available} className="w-full">
            Sign in with GitHub
          </Button>
          {!available ? (
            <p className="text-[12px] leading-snug text-muted-foreground">
              No OAuth client id is configured. Open the extension popup to set one or paste a token.
            </p>
          ) : null}
          {showTokenHint ? (
            <p className="text-[12px] leading-snug text-muted-foreground">
              Prefer a personal access token? Open the extension popup to paste one.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
