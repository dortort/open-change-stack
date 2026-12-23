import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[var(--radius-control)] px-1.5 py-0.5 text-[12px] font-medium leading-none",
  {
    variants: {
      variant: {
        quiet: "text-muted-foreground",
        medium: "bg-[var(--risk-med-bg)] text-[var(--risk-med-fg)]",
        high: "bg-[var(--risk-high-bg)] text-[var(--risk-high-fg)]",
        outline: "border border-border text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "quiet",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps): React.JSX.Element {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
