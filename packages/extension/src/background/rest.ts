import { extractEnvelopeFromMarkdown, STICKY_MARKER, type TransportEnvelope } from "@open-changestack/schema";

const API_BASE = "https://api.github.com";

export class GhHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GhHttpError";
    this.status = status;
  }
}

export interface RestDeps {
  fetchImpl: typeof fetch;
  token: string | null;
  apiBase?: string;
}

function headers(deps: RestDeps, accept: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (deps.token) h.Authorization = `Bearer ${deps.token}`;
  return h;
}

function base(deps: RestDeps): string {
  return deps.apiBase ?? API_BASE;
}

async function requestText(deps: RestDeps, path: string, accept: string): Promise<string> {
  const res = await deps.fetchImpl(`${base(deps)}${path}`, { headers: headers(deps, accept) });
  if (!res.ok) throw new GhHttpError(res.status, `GitHub request failed (${res.status}) for ${path}`);
  return res.text();
}

async function requestJson<T>(deps: RestDeps, path: string, accept = "application/vnd.github+json"): Promise<T> {
  const text = await requestText(deps, path, accept);
  return JSON.parse(text) as T;
}

function seg(value: string | number): string {
  return encodeURIComponent(String(value));
}

export async function getPull(
  deps: RestDeps,
  owner: string,
  repo: string,
  number: number,
): Promise<{ headSha: string; baseSha: string; nodeId: string }> {
  const pull = await requestJson<{ head: { sha: string }; base: { sha: string }; node_id: string }>(
    deps,
    `/repos/${seg(owner)}/${seg(repo)}/pulls/${seg(number)}`,
  );
  return { headSha: pull.head.sha, baseSha: pull.base.sha, nodeId: pull.node_id };
}

export async function getPullDiff(deps: RestDeps, owner: string, repo: string, number: number): Promise<string> {
  return requestText(deps, `/repos/${seg(owner)}/${seg(repo)}/pulls/${seg(number)}`, "application/vnd.github.v3.diff");
}

const MAX_FILE_BYTES = 1_048_576;

export async function getFileContents(
  deps: RestDeps,
  owner: string,
  repo: string,
  path: string,
  ref: string,
): Promise<string> {
  const segments = path.split("/").map(encodeURIComponent).join("/");
  const url = `${base(deps)}/repos/${seg(owner)}/${seg(repo)}/contents/${segments}?ref=${encodeURIComponent(ref)}`;
  const res = await deps.fetchImpl(url, { headers: headers(deps, "application/vnd.github.raw") });
  if (!res.ok) throw new GhHttpError(res.status, `GitHub request failed (${res.status}) for ${path}`);
  const length = res.headers.get("content-length");
  if (length !== null && Number(length) > MAX_FILE_BYTES) throw new GhHttpError(422, "file too large");

  const body = res.body;
  if (!body) {
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_FILE_BYTES) throw new GhHttpError(422, "file too large");
    return new TextDecoder().decode(buffer);
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_FILE_BYTES) {
      await reader.cancel();
      throw new GhHttpError(422, "file too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function getBlob(deps: RestDeps, owner: string, repo: string, sha: string): Promise<string> {
  const blob = await requestJson<{ content: string; encoding: string }>(
    deps,
    `/repos/${seg(owner)}/${seg(repo)}/git/blobs/${seg(sha)}`,
  );
  return blob.content.replace(/\s/g, "");
}

export interface RestIssueComment {
  id: number;
  body: string;
  user: { login: string; type: string } | null;
  created_at: string;
}

export async function listIssueComments(
  deps: RestDeps,
  owner: string,
  repo: string,
  number: number,
): Promise<RestIssueComment[]> {
  const all: RestIssueComment[] = [];
  for (let page = 1; ; page++) {
    const batch = await requestJson<RestIssueComment[]>(
      deps,
      `/repos/${seg(owner)}/${seg(repo)}/issues/${seg(number)}/comments?per_page=100&page=${page}`,
    );
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

export async function getStickyEnvelope(
  deps: RestDeps,
  owner: string,
  repo: string,
  number: number,
): Promise<TransportEnvelope | null> {
  const comments = await listIssueComments(deps, owner, repo, number);
  const sorted = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const comment of sorted) {
    if (comment.user?.login === "github-actions[bot]" && comment.body.includes(STICKY_MARKER)) {
      return extractEnvelopeFromMarkdown(comment.body);
    }
  }
  return null;
}
