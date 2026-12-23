import { useState } from "react";
import { Button } from "./components/ui/button.tsx";
import { Textarea } from "./components/ui/textarea.tsx";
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
      <div className="flex flex-col gap-3 p-3">
        <strong className="text-[13px] font-semibold text-foreground">
          Comment on {target.path} ({target.side} {target.startLine}
          {target.endLine !== target.startLine ? `-${target.endLine}` : ""})
        </strong>
        <Textarea
          ref={bodyRef}
          data-testid="ocs-composer-body"
          placeholder="Leave a review comment"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {target.side === "RIGHT" ? (
          <Textarea
            data-testid="ocs-composer-suggestion"
            placeholder="Optional suggestion (replaces the selected lines)"
            value={suggestion}
            onChange={(e) => setSuggestion(e.target.value)}
          />
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            data-testid="ocs-composer-add"
            disabled={body.trim() === ""}
            onClick={() => onAdd(body, suggestion.trim() === "" ? null : suggestion)}
          >
            Add draft
          </Button>
        </div>
      </div>
    </Overlay>
  );
}
