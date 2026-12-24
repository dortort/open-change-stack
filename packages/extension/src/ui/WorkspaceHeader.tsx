import { X } from "lucide-react";
import { useCallback, useState } from "react";
import type { AuthStatus } from "../shared/rpc.ts";
import { BrandMark } from "./components/brand-mark.tsx";
import { useEscapeLayer } from "./components/escape-layer.tsx";
import { Button } from "./components/ui/button.tsx";
import { Kbd } from "./components/ui/kbd.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./components/ui/popover.tsx";
import { SignIn } from "./SignIn.tsx";

interface WorkspaceHeaderProps {
  auth: AuthStatus;
  focusMode?: boolean;
  onSignedIn: () => void;
  onToggleFocus?: () => void;
  onOpenSearch?: () => void;
  onExit: () => void;
}

function SignInButton({ onSignedIn }: { onSignedIn: () => void }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEscapeLayer(open, close);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" data-testid="ocs-signin-open">
          Sign in
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" data-testid="ocs-signin-popover">
        <SignIn
          onSignedIn={() => {
            setOpen(false);
            onSignedIn();
          }}
          showTokenHint
        />
      </PopoverContent>
    </Popover>
  );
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
    <header className="ocs-header">
      <span className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
        <BrandMark className="size-4 shrink-0" />
        Change Stack
      </span>
      {onOpenSearch ? (
        <Button variant="secondary" size="sm" onClick={onOpenSearch} className="gap-2">
          Search
          <Kbd>⌘K</Kbd>
        </Button>
      ) : null}
      {onToggleFocus ? (
        <Button variant="ghost" size="sm" onClick={onToggleFocus} aria-pressed={focusMode}>
          {focusMode ? "Exit focus" : "Focus"}
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {auth.signedIn ? (
          <span className="text-[13px] text-muted-foreground" data-testid="ocs-account">
            Signed in as {auth.login}
          </span>
        ) : (
          <SignInButton onSignedIn={onSignedIn} />
        )}
        <Button variant="ghost" size="icon" aria-label="Close workspace" onClick={onExit}>
          <X />
        </Button>
      </div>
    </header>
  );
}
