import { useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import type { ReviewThread } from "../shared/rpc.ts";
import { Button } from "./components/ui/button.tsx";
import { Textarea } from "./components/ui/textarea.tsx";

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
    <div className="rounded-[var(--radius)] border border-border p-3" data-testid="ocs-thread">
      <strong className="text-[12px] font-semibold text-foreground">
        Thread on {thread.path}
        {thread.line !== null ? `:${thread.line}` : " (outdated)"}
        {resolved ? " · resolved" : ""}
      </strong>
      {comments.map((c) => (
        <div key={c.id} data-testid="ocs-thread-comment" className="mt-1.5 text-[12.5px] text-foreground">
          {c.author ? <span className="text-muted-foreground">{c.author}: </span> : null}
          {c.body}
        </div>
      ))}
      <Textarea
        data-testid="ocs-thread-reply"
        value={replyBody}
        onChange={(e) => setReplyBody(e.target.value)}
        placeholder="Reply to this thread…"
        rows={2}
        className="mt-2 min-h-[48px]"
      />
      <div className="mt-2 flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          data-testid="ocs-thread-reply-submit"
          onClick={() => void sendReply()}
          disabled={busy || replyBody.trim().length === 0}
        >
          Reply
        </Button>
        <Button
          variant="secondary"
          size="sm"
          data-testid="ocs-thread-resolve"
          onClick={() => void toggleResolved()}
          disabled={busy}
        >
          {resolved ? "Unresolve" : "Resolve"}
        </Button>
      </div>
      {error ? (
        <div className="ocs-banner ocs-banner-error mt-2" data-testid="ocs-thread-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
