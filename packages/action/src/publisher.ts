import {
  buildInlineEnvelope,
  type ChangeStackArtifactV1,
  COMMENT_MAX_CHARS,
  encodeArtifact,
  fitsInline,
  type Logger,
  REF_BLOB_PATH,
  type RefPointerEnvelope,
  refNameFor,
  refPrefixFor,
  STICKY_MARKER,
  type TransportEnvelope,
} from "@open-changestack/schema";
import { type GitHubClient, GitHubHttpError, type IssueComment } from "./github-client.ts";
import { renderSkipNotice, renderStickyComment, renderSupersededNotice } from "./render.ts";

export interface PublisherDeps {
  gh: GitHubClient;
  logger: Logger;
  serverUrl: string;
}

export interface PublishOutcome {
  tier: "inline" | "git-ref" | "markdown-only";
  commentId: number;
  created: boolean;
  ref: string | null;
  payloadChars: number;
  gzipBytes: number;
  commentChars: number;
  diagramIncluded: boolean;
  trimmed: boolean;
  warnings: string[];
}

export type SkipOutcome = {
  action: "none" | "created-notice" | "updated-notice" | "superseded" | "unchanged";
  commentId: number | null;
};

export type StickyKind = "walkthrough" | "superseded" | "skip-notice";

type Form = "full" | "no-diagram" | "trimmed";

export function classifySticky(body: string): StickyKind {
  const secondLine = body.split("\n")[1];
  if (secondLine === "### Change Stack superseded") return "superseded";
  if (secondLine === "### Change Stack skipped") return "skip-notice";
  return "walkthrough";
}

export async function findStickyComment(gh: GitHubClient, prNumber: number): Promise<IssueComment | null> {
  const comments = await gh.listIssueComments(prNumber);
  const matches = comments.filter((c) => c.body.includes(STICKY_MARKER) && c.user.type === "Bot");
  if (matches.length === 0) return null;
  matches.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  return matches[0] ?? null;
}

async function upsertSticky(
  gh: GitHubClient,
  prNumber: number,
  body: string,
): Promise<{ comment: IssueComment; created: boolean }> {
  const existing = await findStickyComment(gh, prNumber);
  if (existing) {
    const comment = await gh.updateIssueComment(existing.id, body);
    return { comment, created: false };
  }
  const comment = await gh.createIssueComment(prNumber, body);
  return { comment, created: true };
}

export async function writeOrphanRef(
  gh: GitHubClient,
  a: { prNumber: number; headSha: string; data: string; gzipBytes: number },
): Promise<RefPointerEnvelope> {
  const blob = await gh.createBlob({ content: a.data, encoding: "base64" });
  const tree = await gh.createTree([{ path: REF_BLOB_PATH, mode: "100644", type: "blob", sha: blob.sha }]);
  const commit = await gh.createCommit({
    message: `changestack: PR #${a.prNumber} snapshot ${a.headSha.slice(0, 7)}`,
    tree: tree.sha,
    parents: [],
  });
  const ref = refNameFor(a.prNumber, a.headSha);
  try {
    await gh.createRef(ref, commit.sha);
  } catch (err) {
    if (err instanceof GitHubHttpError && err.status === 422) {
      await gh.updateRef(ref, commit.sha, true);
    } else {
      throw err;
    }
  }
  return { mode: "git-ref", v: "1.0", sha: a.headSha, ref, blob_sha: blob.sha, size_bytes: a.gzipBytes };
}

export async function cleanupRefs(d: PublisherDeps, prNumber: number): Promise<string[]> {
  const refs = await d.gh.listMatchingRefs(refPrefixFor(prNumber));
  for (const ref of refs) {
    await d.gh.deleteRef(ref);
  }
  return refs;
}

function hasDiagram(artifact: ChangeStackArtifactV1): boolean {
  return artifact.layers.some((l) => l.diagram !== null);
}

export function leanArtifact(artifact: ChangeStackArtifactV1): ChangeStackArtifactV1 {
  return {
    ...artifact,
    layers: artifact.layers.map((layer) => ({
      ...layer,
      hunks: layer.hunks.map((hunk) => {
        const { note, complexity, ...rest } = hunk;
        return rest;
      }),
    })),
  };
}

function firstFittingForm(
  render: (envelope: TransportEnvelope | null, form: Form) => string,
  envelope: TransportEnvelope | null,
  forms: Form[],
): { body: string; form: Form } {
  let last: { body: string; form: Form } | null = null;
  for (const form of forms) {
    const body = render(envelope, form);
    last = { body, form };
    if (body.length <= COMMENT_MAX_CHARS) return { body, form };
  }
  return last as { body: string; form: Form };
}

interface Encoded {
  data: string;
  gzipBytes: number;
}

export async function publishArtifact(
  d: PublisherDeps,
  a: { prNumber: number; artifact: ChangeStackArtifactV1; storageMode: "auto" | "comment-only" | "git-ref-only" },
): Promise<PublishOutcome> {
  const { artifact, prNumber, storageMode } = a;
  const enc = await encodeArtifact(artifact);
  const payloadChars = enc.data.length;
  const headSha = artifact.snapshot.head_sha;

  const renderWith =
    (art: ChangeStackArtifactV1, gzipBytes: number) =>
    (envelope: TransportEnvelope | null, form: Form): string =>
      renderStickyComment({ artifact: art, envelope, gzipBytes, serverUrl: d.serverUrl, form });

  const render = renderWith(artifact, enc.gzipBytes);

  const finish = async (
    art: ChangeStackArtifactV1,
    published: Encoded,
    tier: PublishOutcome["tier"],
    body: string,
    form: Form,
    ref: string | null,
    warnings: string[],
  ): Promise<PublishOutcome> => {
    const { comment, created } = await upsertSticky(d.gh, prNumber, body);
    return {
      tier,
      commentId: comment.id,
      created,
      ref,
      payloadChars: published.data.length,
      gzipBytes: published.gzipBytes,
      commentChars: body.length,
      diagramIncluded: form === "full" && hasDiagram(art),
      trimmed: form === "trimmed",
      warnings,
    };
  };

  const tryInline = async (
    art: ChangeStackArtifactV1,
    published: Encoded,
    warnings: string[],
  ): Promise<PublishOutcome | null> => {
    const inlineEnvelope = buildInlineEnvelope(art.snapshot.head_sha, published.data);
    const renderArt = renderWith(art, published.gzipBytes);
    const full = renderArt(inlineEnvelope, "full");
    if (full.length <= COMMENT_MAX_CHARS) return finish(art, published, "inline", full, "full", null, warnings);
    const noDiagram = renderArt(inlineEnvelope, "no-diagram");
    if (noDiagram.length <= COMMENT_MAX_CHARS) {
      return finish(art, published, "inline", noDiagram, "no-diagram", null, warnings);
    }
    return null;
  };

  const encFitsInline = fitsInline(enc.data);

  if (storageMode !== "git-ref-only" && encFitsInline) {
    const inline = await tryInline(artifact, enc, []);
    if (inline !== null) return inline;
  }

  if (storageMode === "comment-only") {
    if (!encFitsInline) {
      const lean = leanArtifact(artifact);
      const leanEnc = await encodeArtifact(lean);
      if (fitsInline(leanEnc.data)) {
        const inline = await tryInline(lean, leanEnc, [
          "The payload was over the inline limit, so hunk notes were left out of the embedded walkthrough.",
        ]);
        if (inline !== null) return inline;
      }
    }
    const { body, form } = firstFittingForm(render, null, ["full", "no-diagram", "trimmed"]);
    const warning = encFitsInline
      ? `Payload of ${payloadChars} chars fits inline but the comment would exceed ${COMMENT_MAX_CHARS} characters; published the walkthrough without a payload (storage-mode: comment-only)`
      : `Payload of ${payloadChars} chars exceeds 48000; published the walkthrough without a payload (storage-mode: comment-only)`;
    const warnings = [warning];
    if (form === "trimmed") warnings.push(`Comment trimmed to fit ${COMMENT_MAX_CHARS} characters`);
    return finish(artifact, { data: "", gzipBytes: 0 }, "markdown-only", body, form, null, warnings);
  }

  let envelope: RefPointerEnvelope;
  try {
    envelope = await writeOrphanRef(d.gh, { prNumber, headSha, data: enc.data, gzipBytes: enc.gzipBytes });
  } catch (err) {
    if (storageMode === "auto" && err instanceof GitHubHttpError && (err.status === 403 || err.status === 404)) {
      const lean = leanArtifact(artifact);
      const leanEnc = await encodeArtifact(lean);
      if (fitsInline(leanEnc.data)) {
        const inline = await tryInline(lean, leanEnc, [
          `The payload ref could not be written (HTTP ${err.status}), so the walkthrough was embedded without hunk notes.`,
        ]);
        if (inline !== null) return inline;
      }
    }
    throw err;
  }
  const { body, form } = firstFittingForm(render, envelope, ["full", "no-diagram", "trimmed"]);
  const warnings = form === "trimmed" ? [`Comment trimmed to fit ${COMMENT_MAX_CHARS} characters`] : [];
  return finish(artifact, enc, "git-ref", body, form, envelope.ref, warnings);
}

export async function publishSkip(
  d: PublisherDeps,
  a: {
    prNumber: number;
    headSha: string;
    reason: string;
    commentOnSkip: boolean;
    forceLabel: string;
    forceable: boolean;
  },
): Promise<SkipOutcome> {
  const { prNumber, headSha, reason, commentOnSkip, forceLabel, forceable } = a;
  const existing = await findStickyComment(d.gh, prNumber);

  if (!existing) {
    if (!commentOnSkip) return { action: "none", commentId: null };
    const body = renderSkipNotice({ headSha, reason, forceLabel, forceable });
    const comment = await d.gh.createIssueComment(prNumber, body);
    return { action: "created-notice", commentId: comment.id };
  }

  const kind = classifySticky(existing.body);
  if (kind === "skip-notice") {
    const body = renderSkipNotice({ headSha, reason, forceLabel, forceable });
    if (body === existing.body) return { action: "unchanged", commentId: existing.id };
    const comment = await d.gh.updateIssueComment(existing.id, body);
    return { action: "updated-notice", commentId: comment.id };
  }

  const body = renderSupersededNotice({ headSha, reason, forceLabel, forceable });
  if (body === existing.body) return { action: "unchanged", commentId: existing.id };
  await d.gh.updateIssueComment(existing.id, body);
  return { action: "superseded", commentId: existing.id };
}
