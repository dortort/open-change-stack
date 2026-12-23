import { useState } from "react";
import { Overlay, useAutoFocus } from "./Overlay.tsx";

export interface ComposerTarget {
  hunkId: string;
  layerId: string;
  path: string;
  side: "LEFT" | "RIGHT";
  startLine: number;
  endLine: number;
}

interface DraftComposerProps {
  target: ComposerTarget;
  onAdd: (body: string, suggestion: string | null) => void;
  onClose: () => void;
}

export function DraftComposer({ target, onAdd, onClose }: DraftComposerProps): React.JSX.Element {
  const [body, setBody] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const bodyRef = useAutoFocus<HTMLTextAreaElement>();

  return (
    <Overlay testId="ocs-composer" onClose={onClose}>
      <div style={{ padding: 12 }} className="ocs-stack">
        <strong>
          Comment on {target.path} ({target.side} {target.startLine}
          {target.endLine !== target.startLine ? `-${target.endLine}` : ""})
        </strong>
        <textarea
          ref={bodyRef}
          className="ocs-textarea"
          data-testid="ocs-composer-body"
          placeholder="Leave a review comment"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {target.side === "RIGHT" ? (
          <textarea
            className="ocs-textarea"
            data-testid="ocs-composer-suggestion"
            placeholder="Optional suggestion (replaces the selected lines)"
            value={suggestion}
            onChange={(e) => setSuggestion(e.target.value)}
          />
        ) : null}
        <div className="ocs-row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="ocs-composer-add"
            disabled={body.trim() === ""}
            onClick={() => onAdd(body, suggestion.trim() === "" ? null : suggestion)}
          >
            Add draft
          </button>
        </div>
      </div>
    </Overlay>
  );
}
