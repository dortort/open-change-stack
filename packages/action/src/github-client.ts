export interface GitHubClientOptions {
  token: string;
  apiUrl: string;
  owner: string;
  repo: string;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

export interface PullInfo {
  number: number;
  headSha: string;
  baseSha: string;
  changedFiles: number;
  labels: string[];
  title: string;
  body: string;
  nodeId: string;
}

export interface IssueComment {
  id: number;
  body: string;
  user: { login: string; type: string };
  created_at: string;
}

export class GitHubHttpError extends Error {
  readonly status: number;
  readonly method: string;
  readonly path: string;
  readonly bodySnippet: string;
  constructor(status: number, method: string, path: string, bodySnippet: string) {
    super(`GitHub ${method} ${path} failed with HTTP ${status}: ${bodySnippet}`);
    this.name = "GitHubHttpError";
    this.status = status;
    this.method = method;
    this.path = path;
    this.bodySnippet = bodySnippet;
  }
}

export interface GitHubClient {
  getPull(n: number): Promise<PullInfo>;
  getPullDiff(n: number): Promise<string>;
  compare(base: string, head: string): Promise<{ merge_base_commit: { sha: string } }>;
  getFileContent(path: string, ref: string): Promise<string | null>;
  listIssueComments(n: number): Promise<IssueComment[]>;
  createIssueComment(n: number, body: string): Promise<IssueComment>;
  updateIssueComment(id: number, body: string): Promise<IssueComment>;
  createBlob(b: { content: string; encoding: "base64" }): Promise<{ sha: string }>;
  createTree(tree: Array<{ path: string; mode: "100644"; type: "blob"; sha: string }>): Promise<{ sha: string }>;
  createCommit(c: { message: string; tree: string; parents: string[] }): Promise<{ sha: string }>;
  createRef(ref: string, sha: string): Promise<void>;
  updateRef(ref: string, sha: string, force: boolean): Promise<void>;
  listMatchingRefs(prefix: string): Promise<string[]>;
  deleteRef(ref: string): Promise<void>;
}

const API_VERSION = "2022-11-28";
const DEFAULT_USER_AGENT = "open-changestack-action";

function refAlreadyGone(err: GitHubHttpError): boolean {
  if (err.status === 404) return true;
  return err.status === 422 && /reference does not exist/i.test(err.bodySnippet);
}

function encodePath(path: string): string {
  return path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function parseNextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (match?.[1]) return match[1];
  }
  return null;
}

interface RawComment {
  id: number;
  body?: string | null;
  user?: { login?: string; type?: string } | null;
  created_at?: string;
}

function mapComment(c: RawComment): IssueComment {
  return {
    id: c.id,
    body: c.body ?? "",
    user: { login: c.user?.login ?? "", type: c.user?.type ?? "" },
    created_at: c.created_at ?? "",
  };
}

export function createGitHubClient(o: GitHubClientOptions): GitHubClient {
  const fetchImpl = o.fetchImpl ?? fetch;
  const userAgent = o.userAgent ?? DEFAULT_USER_AGENT;
  const base = o.apiUrl.replace(/\/+$/, "");
  const repoBase = `/repos/${encodeURIComponent(o.owner)}/${encodeURIComponent(o.repo)}`;

  interface RequestOptions {
    method?: string;
    accept?: string;
    body?: unknown;
    allow404?: boolean;
    absoluteUrl?: string;
  }

  async function request(path: string, opts: RequestOptions = {}): Promise<Response> {
    const method = opts.method ?? "GET";
    const url = opts.absoluteUrl ?? base + path;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${o.token}`,
      "X-GitHub-Api-Version": API_VERSION,
      "User-Agent": userAgent,
      Accept: opts.accept ?? "application/vnd.github+json",
    };
    const init: RequestInit = { method, headers };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    const res = await fetchImpl(url, init);
    if (!res.ok && !(opts.allow404 === true && res.status === 404)) {
      const text = await res.text().catch(() => "");
      throw new GitHubHttpError(res.status, method, path, text.slice(0, 500));
    }
    return res;
  }

  async function json<T>(path: string, opts?: RequestOptions): Promise<T> {
    const res = await request(path, opts);
    return (await res.json()) as T;
  }

  function stripRefs(ref: string): string {
    return encodePath(ref.replace(/^refs\//, ""));
  }

  return {
    async getPull(n: number): Promise<PullInfo> {
      const j = await json<{
        number: number;
        head: { sha: string };
        base: { sha: string };
        changed_files: number;
        labels?: Array<{ name: string }>;
        title?: string;
        body?: string | null;
        node_id: string;
      }>(`${repoBase}/pulls/${n}`);
      return {
        number: j.number,
        headSha: j.head.sha,
        baseSha: j.base.sha,
        changedFiles: j.changed_files,
        labels: (j.labels ?? []).map((l) => l.name),
        title: j.title ?? "",
        body: j.body ?? "",
        nodeId: j.node_id,
      };
    },

    async getPullDiff(n: number): Promise<string> {
      const res = await request(`${repoBase}/pulls/${n}`, { accept: "application/vnd.github.v3.diff" });
      return res.text();
    },

    async compare(baseRef: string, headRef: string): Promise<{ merge_base_commit: { sha: string } }> {
      const range = `${encodeURIComponent(baseRef)}...${encodeURIComponent(headRef)}`;
      const j = await json<{ merge_base_commit: { sha: string } }>(`${repoBase}/compare/${range}`);
      return { merge_base_commit: { sha: j.merge_base_commit.sha } };
    },

    async getFileContent(path: string, ref: string): Promise<string | null> {
      const res = await request(`${repoBase}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, {
        accept: "application/vnd.github.raw",
        allow404: true,
      });
      if (res.status === 404) return null;
      return res.text();
    },

    async listIssueComments(n: number): Promise<IssueComment[]> {
      const out: IssueComment[] = [];
      let page = 1;
      for (;;) {
        const batch = await json<RawComment[]>(`${repoBase}/issues/${n}/comments?per_page=100&page=${page}`);
        out.push(...batch.map(mapComment));
        if (batch.length < 100) break;
        page += 1;
      }
      return out;
    },

    async createIssueComment(n: number, body: string): Promise<IssueComment> {
      const j = await json<RawComment>(`${repoBase}/issues/${n}/comments`, { method: "POST", body: { body } });
      return mapComment(j);
    },

    async updateIssueComment(id: number, body: string): Promise<IssueComment> {
      const j = await json<RawComment>(`${repoBase}/issues/comments/${id}`, { method: "PATCH", body: { body } });
      return mapComment(j);
    },

    async createBlob(b: { content: string; encoding: "base64" }): Promise<{ sha: string }> {
      const j = await json<{ sha: string }>(`${repoBase}/git/blobs`, { method: "POST", body: b });
      return { sha: j.sha };
    },

    async createTree(
      tree: Array<{ path: string; mode: "100644"; type: "blob"; sha: string }>,
    ): Promise<{ sha: string }> {
      const j = await json<{ sha: string }>(`${repoBase}/git/trees`, { method: "POST", body: { tree } });
      return { sha: j.sha };
    },

    async createCommit(c: { message: string; tree: string; parents: string[] }): Promise<{ sha: string }> {
      const j = await json<{ sha: string }>(`${repoBase}/git/commits`, { method: "POST", body: c });
      return { sha: j.sha };
    },

    async createRef(ref: string, sha: string): Promise<void> {
      await request(`${repoBase}/git/refs`, { method: "POST", body: { ref, sha } });
    },

    async updateRef(ref: string, sha: string, force: boolean): Promise<void> {
      await request(`${repoBase}/git/refs/${stripRefs(ref)}`, { method: "PATCH", body: { sha, force } });
    },

    async listMatchingRefs(prefix: string): Promise<string[]> {
      const out: string[] = [];
      let next: string | null = `${base}${repoBase}/git/matching-refs/${stripRefs(prefix)}?per_page=100`;
      while (next !== null) {
        const res = await request("", { absoluteUrl: next });
        const batch = (await res.json()) as Array<{ ref: string }>;
        out.push(...batch.map((r) => r.ref));
        next = parseNextLink(res.headers.get("link"));
      }
      return out;
    },

    async deleteRef(ref: string): Promise<void> {
      try {
        await request(`${repoBase}/git/refs/${stripRefs(ref)}`, { method: "DELETE" });
      } catch (err) {
        if (err instanceof GitHubHttpError && refAlreadyGone(err)) return;
        throw err;
      }
    },
  };
}
