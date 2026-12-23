import type * as React from "react";
import { cn } from "../../lib/utils.ts";

export function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>): React.JSX.Element {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 items-center rounded-[4px] border border-border bg-muted px-1 font-mono text-[11px] leading-none text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
