import { useCallback, useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import type { AuthStatus } from "../shared/rpc.ts";
import { ErrorPanel } from "./ErrorPanel.tsx";
import { WorkspaceHeader } from "./WorkspaceHeader.tsx";

interface EnvelopeErrorViewProps {
  message: string;
  initialAuth: AuthStatus;
  onRetry: () => void;
  onExit: () => void;
}

export function EnvelopeErrorView({
  message,
  initialAuth,
  onRetry,
  onExit,
}: EnvelopeErrorViewProps): React.JSX.Element {
  const [auth, setAuth] = useState<AuthStatus>(initialAuth);
  const handleSignedIn = useCallback((): void => {
    void (async () => {
      const res = await rpc({ type: "auth.status" });
      if (res.ok) setAuth(res.data);
      onRetry();
    })();
  }, [onRetry]);
  return (
    <>
      <WorkspaceHeader auth={auth} onSignedIn={handleSignedIn} onExit={onExit} />
      <ErrorPanel message={message} signIn auth={auth} onSignedIn={handleSignedIn} />
    </>
  );
}
