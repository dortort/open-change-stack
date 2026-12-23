import { useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import type { ReviewThread } from "../shared/rpc.ts";

export interface ThreadComment {
  id: string;
  body: string;
  author: string | null;
  createdAt: string;
  url: string;
}

interface ThreadPanelProps {
  thread: ReviewThread;
  resolved: boolean;
  viewerLogin: string | null;
  onResolvedChange: (threadId: string, isResolved: boolean) => void;
  onReplyPosted: (threadId: string, comment: ThreadComment) => void;
}

export function ThreadPanel({
  thread,
  resolved,
  viewerLogin,
  onResolvedChange,
  onReplyPosted,
}: ThreadPanelProps): React.JSX.Element {
  const [comments, setComments] = useState<ThreadComment[]>(thread.comments);
  const [replyBody, setReplyBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendReply = async (): Promise<void> => {
    const body = replyBody.trim();
    if (body.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    const optimisticId = `pending-${Date.now()}`;
    const optimistic: ThreadComment = {
      id: optimisticId,
      body,
      author: viewerLogin,
      createdAt: new Date().toISOString(),
      url: "",
    };
    setComments((prev) => [...prev, optimistic]);
    setReplyBody("");
    const res = await rpc({ type: "gh.replyThread", threadId: thread.id, body });
    setBusy(false);
    if (res.ok) {
      const confirmed: ThreadComment = { ...optimistic, id: res.data.commentId, url: res.data.url };
      setComments((prev) => prev.map((c) => (c.id === optimisticId ? confirmed : c)));
      onReplyPosted(thread.id, confirmed);
    } else {
      setComments((prev) => prev.filter((c) => c.id !== optimisticId));
      setReplyBody(body);
      setError(res.error.message);
    }
  };

  const toggleResolved = async (): Promise<void> => {
    if (busy) return;
    const next = !resolved;
    setBusy(true);
    setError(null);
    onResolvedChange(thread.id, next);
    const res = await rpc({ type: "gh.setThreadResolved", threadId: thread.id, resolved: next });
    setBusy(false);
    if (res.ok) {
      onResolvedChange(thread.id, res.data.isResolved);
    } else {
      onResolvedChange(thread.id, resolved);
      setError(res.error.message);
    }
  };

  return (
    <div className="ocs-finding" data-testid="ocs-thread">
      <strong style={{ fontSize: 12 }}>
        Thread on {thread.path}
        {thread.line !== null ? `:${thread.line}` : " (outdated)"}
        {resolved ? " · resolved" : ""}
      </strong>
      {comments.map((c) => (
        <div key={c.id} data-testid="ocs-thread-comment" style={{ fontSize: 12.5, marginTop: 4 }}>
          <span style={{ color: "var(--ocs-text-muted)" }}>{c.author ?? "unknown"}: </span>
          {c.body}
        </div>
      ))}
      <textarea
        data-testid="ocs-thread-reply"
        value={replyBody}
        onChange={(e) => setReplyBody(e.target.value)}
        placeholder="Reply to this thread…"
        rows={2}
        style={{ marginTop: 6, width: "100%", boxSizing: "border-box" }}
      />
      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
        <button
          type="button"
          className="btn"
          style={{ fontSize: 12 }}
          data-testid="ocs-thread-reply-submit"
          onClick={() => void sendReply()}
          disabled={busy || replyBody.trim().length === 0}
        >
          Reply
        </button>
        <button
          type="button"
          className="btn"
          style={{ fontSize: 12 }}
          data-testid="ocs-thread-resolve"
          onClick={() => void toggleResolved()}
          disabled={busy}
        >
          {resolved ? "Unresolve" : "Resolve"}
        </button>
      </div>
      {error ? (
        <div className="ocs-banner ocs-banner-error" data-testid="ocs-thread-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
