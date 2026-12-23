import type * as React from "react";
import { cn } from "../../lib/utils.ts";

export function Input({ className, type, ...props }: React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  return (
    <input
      type={type ?? "text"}
      className={cn(
        "ocs-focus flex h-8 w-full rounded-[var(--radius-control)] border border-input bg-background px-2.5 text-[13px] text-foreground placeholder:text-muted-foreground disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
