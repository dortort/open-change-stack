import { useCallback, useRef, useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import type { AuthStatus } from "../shared/rpc.ts";
import { Button } from "./components/ui/button.tsx";
import { ErrorPanel } from "./ErrorPanel.tsx";
import { WorkspaceHeader } from "./WorkspaceHeader.tsx";

interface EnvelopeErrorViewProps {
  message: string;
  initialAuth: AuthStatus;
  onRetry: () => Promise<boolean>;
  onExit: () => void;
}

export function EnvelopeErrorView({
  message,
  initialAuth,
  onRetry,
  onExit,
}: EnvelopeErrorViewProps): React.JSX.Element {
  const [auth, setAuth] = useState<AuthStatus>(initialAuth);
  const [retrying, setRetrying] = useState(false);
  const inFlight = useRef(false);

  const retry = useCallback((): void => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRetrying(true);
    void onRetry().finally(() => {
      inFlight.current = false;
      setRetrying(false);
    });
  }, [onRetry]);

  const handleSignedIn = useCallback((): void => {
    void (async () => {
      const res = await rpc({ type: "auth.status" });
      if (res.ok) setAuth(res.data);
      retry();
    })();
  }, [retry]);

  return (
    <>
      <WorkspaceHeader auth={auth} onSignedIn={handleSignedIn} onExit={onExit} />
      <ErrorPanel message={message} signIn onSignedIn={handleSignedIn}>
        <Button
          variant="secondary"
          size="sm"
          data-testid="ocs-retry"
          onClick={retry}
          disabled={retrying}
          className="mt-3"
        >
          Retry
        </Button>
      </ErrorPanel>
    </>
  );
}
