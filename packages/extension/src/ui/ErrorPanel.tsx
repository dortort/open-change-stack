import { SignIn } from "./SignIn.tsx";

interface ErrorPanelProps {
  message: string;
  signIn: boolean;
  onSignedIn: () => void;
  children?: React.ReactNode;
}

export function ErrorPanel({ message, signIn, onSignedIn, children }: ErrorPanelProps): React.JSX.Element {
  return (
    <div className="ocs-center" data-testid="ocs-error">
      <div className="ocs-banner ocs-banner-error">{message}</div>
      {signIn ? (
        <div className="ocs-stack" style={{ maxWidth: 340, marginTop: 12 }}>
          <div style={{ fontSize: 13 }}>Sign in to GitHub to load this pull request.</div>
          <SignIn onSignedIn={onSignedIn} />
        </div>
      ) : null}
      {children}
    </div>
  );
}
