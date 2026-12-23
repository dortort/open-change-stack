import type { AuthStatus } from "../shared/rpc.ts";
import { SignIn } from "./SignIn.tsx";

interface WorkspaceHeaderProps {
  auth: AuthStatus;
  focusMode?: boolean;
  onSignedIn: () => void;
  onToggleFocus?: () => void;
  onOpenSearch?: () => void;
  onExit: () => void;
}

export function WorkspaceHeader({
  auth,
  focusMode = false,
  onSignedIn,
  onToggleFocus,
  onOpenSearch,
  onExit,
}: WorkspaceHeaderProps): React.JSX.Element {
  return (
    <div className="ocs-header">
      <span className="ocs-header-title">Change Stack</span>
      {onOpenSearch ? (
        <button type="button" className="btn" style={{ fontSize: 12 }} onClick={onOpenSearch}>
          Search
        </button>
      ) : null}
      {onToggleFocus ? (
        <button type="button" className="btn" style={{ fontSize: 12 }} onClick={onToggleFocus}>
          {focusMode ? "Exit focus" : "Focus mode"}
        </button>
      ) : null}
      <span className="ocs-header-spacer" />
      {auth.signedIn ? (
        <span style={{ fontSize: 12, color: "var(--ocs-text-muted)" }}>Signed in as {auth.login}</span>
      ) : (
        <SignIn onSignedIn={onSignedIn} showTokenHint={false} />
      )}
      <button type="button" className="btn" style={{ fontSize: 12 }} onClick={onExit}>
        Close
      </button>
    </div>
  );
}
