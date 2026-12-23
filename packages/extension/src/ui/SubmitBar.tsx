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
    <div className="ocs-stack" style={{ marginTop: "auto" }}>
      <select
        className="btn"
        data-testid="ocs-event"
        value={event}
        onChange={(e) => onEventChange(e.target.value as ReviewEvent)}
      >
        <option value="COMMENT">Comment</option>
        <option value="APPROVE">Approve</option>
        <option value="REQUEST_CHANGES">Request changes</option>
      </select>
      <button
        type="button"
        className="btn btn-primary"
        data-testid="ocs-submit"
        disabled={disabled || submitting}
        onClick={onSubmit}
        style={{ justifyContent: "center" }}
      >
        {label}
      </button>
    </div>
  );
}
