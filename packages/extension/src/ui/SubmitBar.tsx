import { Button } from "./components/ui/button.tsx";

export type ReviewEvent = "COMMENT" | "APPROVE" | "REQUEST_CHANGES";

interface SubmitBarProps {
  draftCount: number;
  event: ReviewEvent;
  onEventChange: (event: ReviewEvent) => void;
  disabled: boolean;
  submitting: boolean;
  resultMessage: string | null;
  onSubmit: () => void;
}

export function SubmitBar({
  draftCount,
  event,
  onEventChange,
  disabled,
  submitting,
  resultMessage,
  onSubmit,
}: SubmitBarProps): React.JSX.Element {
  const label = submitting
    ? "Submitting…"
    : resultMessage !== null
      ? resultMessage
      : `Submit Atomic Review (${draftCount})`;
  return (
    <div className="mt-auto flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-muted-foreground ocs-tnum" data-testid="ocs-draft-count">
          Drafts: {draftCount}
        </span>
        {/* biome-ignore lint/a11y/noLabelWithoutControl: the select is the labelled control, wrapped directly */}
        <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          Event
          <select
            className="ocs-select"
            data-testid="ocs-event"
            value={event}
            onChange={(e) => onEventChange(e.target.value as ReviewEvent)}
          >
            <option value="COMMENT">Comment</option>
            <option value="APPROVE">Approve</option>
            <option value="REQUEST_CHANGES">Request changes</option>
          </select>
        </label>
      </div>
      <Button
        data-testid="ocs-submit"
        className="w-full justify-center"
        disabled={disabled || submitting}
        onClick={onSubmit}
      >
        {label}
      </Button>
    </div>
  );
}
