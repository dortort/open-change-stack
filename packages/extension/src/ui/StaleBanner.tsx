import { TriangleAlert } from "lucide-react";

interface StaleBannerProps {
  message: string;
}

export function StaleBanner({ message }: StaleBannerProps): React.JSX.Element {
  return (
    <div className="ocs-banner ocs-banner-stale mb-3" data-testid="ocs-stale">
      <TriangleAlert className="size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
