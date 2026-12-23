import { CircleAlert } from "lucide-react";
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
      <div className="ocs-banner ocs-banner-error">
        <CircleAlert className="size-4 shrink-0" />
        <span>{message}</span>
      </div>
      {signIn ? (
        <div className="mt-3 flex max-w-sm flex-col gap-2">
          <div className="text-[13px] text-foreground">Sign in to GitHub to load this pull request.</div>
          <SignIn onSignedIn={onSignedIn} />
        </div>
      ) : null}
      {children}
    </div>
  );
}
