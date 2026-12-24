import { BRAND_MARK_PATH, BRAND_MARK_VIEWBOX } from "../../shared/brand-mark.ts";

export function BrandMark({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg
      viewBox={BRAND_MARK_VIEWBOX}
      width="16"
      height="16"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
      data-testid="ocs-brand-mark"
    >
      <path d={BRAND_MARK_PATH} />
    </svg>
  );
}
