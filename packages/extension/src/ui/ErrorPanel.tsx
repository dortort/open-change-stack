import type { AuthStatus } from "../shared/rpc.ts";
import { SignIn } from "./SignIn.tsx";

interface ErrorPanelProps {
  message: string;
  signIn: boolean;
  auth: AuthStatus;
  onSignedIn: () => void;
  children?: React.ReactNode;
}

export function ErrorPanel({ message, signIn, auth, onSignedIn, children }: ErrorPanelProps): React.JSX.Element {
  return (
    <div className="ocs-center" data-testid="ocs-error">
      <div className="ocs-banner ocs-banner-error">{message}</div>
      {signIn && !auth.signedIn ? (
        <div className="ocs-stack" style={{ maxWidth: 340, marginTop: 12 }}>
          <div style={{ fontSize: 13 }}>Sign in to GitHub to load this pull request.</div>
          <SignIn onSignedIn={onSignedIn} />
        </div>
      ) : null}
      {children}
    </div>
  );
}
