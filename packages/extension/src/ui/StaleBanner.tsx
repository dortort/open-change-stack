interface StaleBannerProps {
  message: string;
}

export function StaleBanner({ message }: StaleBannerProps): React.JSX.Element {
  return (
    <div className="ocs-banner ocs-banner-stale" data-testid="ocs-stale">
      {message}
    </div>
  );
}
