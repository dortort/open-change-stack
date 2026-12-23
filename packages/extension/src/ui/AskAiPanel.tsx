import { useEffect, useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import type { AiProvider } from "../shared/rpc.ts";
import { Overlay, useAutoFocus } from "./Overlay.tsx";

export interface AskAiTarget {
  layer: { title: string; rationale: string };
  selection: { path: string; side: "LEFT" | "RIGHT"; startLine: number; endLine: number; code: string };
}

interface AskAiPanelProps {
  target: AskAiTarget;
  onClose: () => void;
}

export function AskAiPanel({ target, onClose }: AskAiPanelProps): React.JSX.Element {
  const [provider, setProvider] = useState<AiProvider | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const questionRef = useAutoFocus<HTMLTextAreaElement>();

  useEffect(() => {
    void (async () => {
      const status = await rpc({ type: "ai.status" });
      if (status.ok) {
        setProvider(status.data.provider);
        setEnabled(status.data.enabled && status.data.hasKey);
      }
    })();
  }, []);

  const ask = async (): Promise<void> => {
    if (!provider) return;
    setBusy(true);
    setError(null);
    setAnswer(null);
    const res = await rpc({
      type: "ai.ask",
      provider,
      question,
      layer: target.layer,
      selection: target.selection,
    });
    setBusy(false);
    if (res.ok) setAnswer(res.data.answer);
    else if (res.error.code === "PERMISSION_MISSING") setError("Enable this provider in the extension popup first.");
    else setError(res.error.message);
  };

  return (
    <Overlay testId="ocs-askai" onClose={onClose}>
      <div style={{ padding: 12 }} className="ocs-stack">
        <strong>Ask AI about {target.selection.path}</strong>
        {provider === null ? (
          <div style={{ fontSize: 12.5, color: "var(--ocs-text-muted)" }}>
            Configure a provider and key in the extension popup to use Ask AI.
          </div>
        ) : (
          <>
            <textarea
              ref={questionRef}
              className="ocs-textarea"
              data-testid="ocs-askai-question"
              placeholder="Ask about this change"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <div className="ocs-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-testid="ocs-askai-send"
                disabled={!enabled || busy || question.trim() === ""}
                onClick={ask}
              >
                {busy ? "Asking…" : "Ask"}
              </button>
            </div>
            {error ? <div className="ocs-banner ocs-banner-error">{error}</div> : null}
            {answer !== null ? (
              <div className="ocs-code-block" data-testid="ocs-askai-answer">
                {answer}
              </div>
            ) : null}
          </>
        )}
      </div>
    </Overlay>
  );
}
