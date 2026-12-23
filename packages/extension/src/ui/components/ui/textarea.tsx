import type * as React from "react";
import { cn } from "../../lib/utils.ts";

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.JSX.Element {
  return (
    <textarea
      className={cn(
        "ocs-focus flex min-h-[72px] w-full resize-y rounded-[var(--radius-control)] border border-input bg-background px-2.5 py-1.5 text-[13px] text-foreground placeholder:text-muted-foreground disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
