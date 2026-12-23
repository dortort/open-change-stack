import type { DraftThread } from "./rpc.ts";
import type { Draft } from "./storage-keys.ts";

export function draftToThread(d: Draft): DraftThread {
  const suggestion = d.suggestion !== null && d.side === "RIGHT" ? `\n\n\`\`\`suggestion\n${d.suggestion}\n\`\`\`` : "";
  const thread: DraftThread = {
    path: d.path,
    body: d.body.trim() + suggestion,
    line: d.endLine,
    side: d.side,
  };
  if (d.startLine !== d.endLine) {
    thread.startLine = d.startLine;
    thread.startSide = d.side;
  }
  return thread;
}
