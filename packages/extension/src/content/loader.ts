import {
  type ChangeStackArtifactV1,
  type DiffManifest,
  DiffParseError,
  decodeArtifact,
  type ParsedDiffFile,
  parseUnifiedDiff,
  type TransportEnvelope,
} from "@open-changestack/schema";
import { readDrafts } from "../shared/drafts.ts";
import { type HydrationResult, hydrate, type MappedThread, mapThreads } from "../shared/hydrate.ts";
import type { AuthStatus, ReviewThread } from "../shared/rpc.ts";
import { buildSearchDocs, type SearchDoc } from "../shared/search.ts";
import { type Draft, draftsKey, type PrCoords, viewedKey } from "../shared/storage-keys.ts";
import { readViewed } from "../shared/viewed.ts";
import { readEnvelopeFromDom } from "./github-dom.ts";
import { rpc } from "./rpc-client.ts";

export interface WorkspaceData {
  coords: PrCoords;
  envelope: TransportEnvelope;
  artifact: ChangeStackArtifactV1;
  manifest: DiffManifest;
  files: ParsedDiffFile[];
  hydration: HydrationResult;
  threads: ReviewThread[];
  mappedThreads: MappedThread[];
  searchDocs: SearchDoc[];
  liveHeadSha: string | null;
  stale: boolean;
  pullRequestId: string | null;
  signedIn: boolean;
  initialViewed: string[];
  initialDrafts: Draft[];
}

export type LoadOutcome =
  | { kind: "none" }
  | { kind: "error"; message: string; signIn: boolean }
  | { kind: "ready"; data: WorkspaceData };

export async function findEnvelope(
  coords: PrCoords,
  opts: { skipDom?: boolean } = {},
): Promise<TransportEnvelope | null> {
  if (!opts.skipDom) {
    const fromDom = readEnvelopeFromDom(document);
    if (fromDom) return fromDom;
  }

  try {
    const res = await fetch(`/${coords.owner}/${coords.repo}/pull/${coords.number}`, {
      credentials: "include",
      headers: { Accept: "text/html" },
    });
    if (res.ok) {
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const fromPage = readEnvelopeFromDom(doc);
      if (fromPage) return fromPage;
    }
  } catch {
    // fall through to the service worker path
  }

  const result = await rpc({
    type: "gh.stickyEnvelope",
    owner: coords.owner,
    repo: coords.repo,
    number: coords.number,
  });
  if (result.ok) return result.data.envelope;
  return null;
}

export type DecodeResult =
  | { kind: "ok"; artifact: ChangeStackArtifactV1 }
  | { kind: "invalid" }
  | { kind: "unavailable" };

export async function decodeEnvelope(coords: PrCoords, envelope: TransportEnvelope): Promise<DecodeResult> {
  let base64: string;
  if (envelope.mode === "inline") {
    base64 = envelope.data;
  } else {
    const blob = await rpc({ type: "gh.blob", owner: coords.owner, repo: coords.repo, sha: envelope.blob_sha });
    if (!blob.ok) return { kind: "unavailable" };
    base64 = blob.data.base64;
  }
  let artifact: ChangeStackArtifactV1;
  try {
    artifact = await decodeArtifact(base64);
  } catch {
    return { kind: "invalid" };
  }
  if (artifact.snapshot.head_sha !== envelope.sha) return { kind: "invalid" };
  const sameRepo = artifact.snapshot.repo.toLowerCase() === `${coords.owner}/${coords.repo}`.toLowerCase();
  if (!sameRepo || artifact.snapshot.pr_number !== coords.number) return { kind: "invalid" };
  return { kind: "ok", artifact };
}

export const ENVELOPE_UNAVAILABLE_MESSAGE = "Could not load this pull request's Change Stack data from GitHub.";

function diffErrorMessage(code: string): string {
  if (code === "UNAUTHENTICATED") return "Sign in to GitHub to load this diff.";
  return "Could not load the pull request diff from GitHub.";
}

export async function loadWorkspace(
  coords: PrCoords,
  envelope: TransportEnvelope,
  artifact: ChangeStackArtifactV1,
  auth: AuthStatus,
): Promise<LoadOutcome> {
  const diffResult = await rpc({ type: "gh.diff", owner: coords.owner, repo: coords.repo, number: coords.number });
  if (!diffResult.ok) {
    return { kind: "error", message: diffErrorMessage(diffResult.error.code), signIn: true };
  }

  let manifest: DiffManifest;
  let files: ParsedDiffFile[] = [];
  try {
    const parsed = await parseUnifiedDiff(diffResult.data.text);
    manifest = parsed.manifest;
    files = parsed.files;
  } catch (err) {
    if (err instanceof DiffParseError) {
      return { kind: "error", message: "This diff cannot be mapped safely.", signIn: false };
    }
    throw err;
  }

  let liveHeadSha: string | null = null;
  let threads: ReviewThread[] = [];
  let pullRequestId: string | null = null;

  if (auth.signedIn) {
    const state = await rpc({ type: "gh.prState", owner: coords.owner, repo: coords.repo, number: coords.number });
    if (state.ok) {
      liveHeadSha = state.data.headSha;
      threads = state.data.threads;
      pullRequestId = state.data.pullRequestId;
    }
  }
  if (liveHeadSha === null) {
    const pull = await rpc({ type: "gh.pull", owner: coords.owner, repo: coords.repo, number: coords.number });
    if (pull.ok) {
      liveHeadSha = pull.data.headSha;
      if (pullRequestId === null) pullRequestId = pull.data.nodeId;
    }
  }

  const hydration = hydrate(artifact, manifest);
  const mappedThreads = auth.signedIn ? mapThreads(threads, hydration, manifest) : [];
  const searchDocs = buildSearchDocs(artifact, hydration);
  const stale = liveHeadSha !== null && liveHeadSha !== artifact.snapshot.head_sha;

  const [initialViewed, initialDrafts] = await Promise.all([
    readViewed(viewedKey(coords)),
    readDrafts(draftsKey(coords, artifact.snapshot.head_sha)),
  ]);

  return {
    kind: "ready",
    data: {
      coords,
      envelope,
      artifact,
      manifest,
      files,
      hydration,
      threads,
      mappedThreads,
      searchDocs,
      liveHeadSha,
      stale,
      pullRequestId,
      signedIn: auth.signedIn,
      initialViewed,
      initialDrafts,
    },
  };
}
