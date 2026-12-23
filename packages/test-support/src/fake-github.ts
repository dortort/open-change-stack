import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface IssueComment {
  id: number;
  body: string;
  user: { login: string; type: string };
  created_at: string;
}

export interface FakeGitHubSeed {
  owner: string;
  repo: string;
  pulls: Record<
    number,
    {
      headSha: string;
      baseSha: string;
      mergeBaseSha: string;
      changedFiles: number;
      labels: string[];
      title: string;
      body: string;
      nodeId: string;
      diff: string | { status: number };
    }
  >;
  files?: Record<string, Record<string, string>>;
  comments?: Record<number, IssueComment[]>;
  refs?: Record<string, string>;
  failures?: Array<{ method: string; path: RegExp; status: number; times?: number; message?: string }>;
}

export interface FakeRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
}

export interface FakeGitHubState {
  pulls: FakeGitHubSeed["pulls"];
  comments: Map<number, IssueComment[]>;
  blobs: Map<string, string>;
  trees: Map<string, unknown>;
  commits: Map<string, { tree: string; parents: string[]; message: string }>;
  refs: Map<string, string>;
  requests: FakeRequest[];
}

interface HandledResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

function sha1Json(obj: unknown): string {
  return createHash("sha1").update(JSON.stringify(obj)).digest("hex");
}

function jsonRes(status: number, obj: unknown, extra: Record<string, string> = {}): HandledResponse {
  return { status, headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(obj) };
}

function textRes(status: number, body: string, contentType = "text/plain"): HandledResponse {
  return { status, headers: { "content-type": contentType }, body };
}

function decodeRefPath(encoded: string): string {
  return `refs/${encoded
    .split("/")
    .map((seg) => decodeURIComponent(seg))
    .join("/")}`;
}

export function createFakeGitHub(seed: FakeGitHubSeed): {
  fetch: typeof fetch;
  state: FakeGitHubState;
  listen(): Promise<{ url: string; close(): Promise<void> }>;
} {
  const comments = new Map<number, IssueComment[]>();
  for (const [n, list] of Object.entries(seed.comments ?? {})) {
    comments.set(
      Number(n),
      list.map((c) => ({ ...c })),
    );
  }
  const refs = new Map<string, string>(Object.entries(seed.refs ?? {}));
  const failures = (seed.failures ?? []).map((f) => ({ ...f, remaining: f.times ?? Number.POSITIVE_INFINITY }));

  const state: FakeGitHubState = {
    pulls: seed.pulls,
    comments,
    blobs: new Map(),
    trees: new Map(),
    commits: new Map(),
    refs,
    requests: [],
  };

  let nextCommentId = 1000;
  for (const list of comments.values()) {
    for (const c of list) nextCommentId = Math.max(nextCommentId, c.id + 1);
  }

  function pullJson(n: number): HandledResponse {
    const p = seed.pulls[n];
    if (!p) return jsonRes(404, { message: "Not Found" });
    return jsonRes(200, {
      number: n,
      head: { sha: p.headSha },
      base: { sha: p.baseSha },
      changed_files: p.changedFiles,
      labels: p.labels.map((name) => ({ name })),
      title: p.title,
      body: p.body,
      node_id: p.nodeId,
    });
  }

  function paginate<T>(
    items: T[],
    query: Record<string, string>,
    origin: string,
    pathname: string,
  ): {
    page: T[];
    link: string | null;
  } {
    const perPage = Number(query.per_page ?? "30") || 30;
    const page = Number(query.page ?? "1") || 1;
    const start = (page - 1) * perPage;
    const slice = items.slice(start, start + perPage);
    const hasNext = start + perPage < items.length;
    if (!hasNext) return { page: slice, link: null };
    const nextUrl = `${origin}${pathname}?per_page=${perPage}&page=${page + 1}`;
    return { page: slice, link: `<${nextUrl}>; rel="next"` };
  }

  function handle(req: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: unknown;
  }): HandledResponse {
    const u = new URL(req.url, "http://127.0.0.1");
    const query: Record<string, string> = {};
    for (const [k, v] of u.searchParams) query[k] = v;
    state.requests.push({ method: req.method, path: u.pathname, query, headers: req.headers, body: req.body });

    for (const f of failures) {
      if (f.method === req.method && f.path.test(u.pathname) && f.remaining > 0) {
        f.remaining -= 1;
        return jsonRes(f.status, { message: f.message ?? `Simulated failure ${f.status}` });
      }
    }

    const repoMatch = u.pathname.match(/^\/repos\/[^/]+\/[^/]+(\/.*)?$/);
    const sub = repoMatch?.[1] ?? "";
    const accept = req.headers.accept ?? "";

    const pullsMatch = sub.match(/^\/pulls\/(\d+)$/);
    if (pullsMatch && req.method === "GET") {
      const n = Number(pullsMatch[1] ?? "");
      if (accept.includes("diff")) {
        const p = seed.pulls[n];
        if (!p) return jsonRes(404, { message: "Not Found" });
        if (typeof p.diff === "object") return textRes(p.diff.status, "diff unavailable");
        return textRes(200, p.diff);
      }
      return pullJson(n);
    }

    const compareMatch = sub.match(/^\/compare\/(.+)$/);
    if (compareMatch && req.method === "GET") {
      const [baseRaw, headRaw] = decodeURIComponent(compareMatch[1] ?? "").split("...");
      const base = baseRaw ?? "";
      const head = headRaw ?? "";
      const pull = Object.values(seed.pulls).find((p) => p.baseSha === base && p.headSha === head);
      return jsonRes(200, { merge_base_commit: { sha: pull?.mergeBaseSha ?? base } });
    }

    const contentsMatch = sub.match(/^\/contents\/(.+)$/);
    if (contentsMatch && req.method === "GET") {
      const path = (contentsMatch[1] ?? "")
        .split("/")
        .map((seg) => decodeURIComponent(seg))
        .join("/");
      const ref = query.ref ?? "";
      const content = seed.files?.[ref]?.[path];
      if (content === undefined) return textRes(404, JSON.stringify({ message: "Not Found" }), "application/json");
      return textRes(200, content, "application/vnd.github.raw");
    }

    const issueCommentsMatch = sub.match(/^\/issues\/(\d+)\/comments$/);
    if (issueCommentsMatch) {
      const n = Number(issueCommentsMatch[1] ?? "");
      if (req.method === "GET") {
        const list = state.comments.get(n) ?? [];
        const { page, link } = paginate(list, query, u.origin, u.pathname);
        return jsonRes(200, page, link ? { link } : {});
      }
      if (req.method === "POST") {
        const body = req.body as { body: string };
        const comment: IssueComment = {
          id: nextCommentId++,
          body: body.body,
          user: { login: "github-actions[bot]", type: "Bot" },
          created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, state.requests.length)).toISOString(),
        };
        const list = state.comments.get(n) ?? [];
        list.push(comment);
        state.comments.set(n, list);
        return jsonRes(201, comment);
      }
    }

    const patchCommentMatch = sub.match(/^\/issues\/comments\/(\d+)$/);
    if (patchCommentMatch && req.method === "PATCH") {
      const id = Number(patchCommentMatch[1] ?? "");
      const body = req.body as { body: string };
      for (const list of state.comments.values()) {
        const found = list.find((c) => c.id === id);
        if (found) {
          found.body = body.body;
          return jsonRes(200, found);
        }
      }
      return jsonRes(404, { message: "Not Found" });
    }

    if (sub === "/git/blobs" && req.method === "POST") {
      const body = req.body as { content: string; encoding: string };
      const sha = sha1Json(body);
      state.blobs.set(sha, body.content);
      return jsonRes(201, { sha });
    }

    if (sub === "/git/trees" && req.method === "POST") {
      const body = req.body as { tree: unknown };
      const sha = sha1Json(body);
      state.trees.set(sha, body.tree);
      return jsonRes(201, { sha });
    }

    if (sub === "/git/commits" && req.method === "POST") {
      const body = req.body as { message: string; tree: string; parents: string[] };
      const sha = sha1Json(body);
      state.commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message });
      return jsonRes(201, { sha });
    }

    if (sub === "/git/refs" && req.method === "POST") {
      const body = req.body as { ref: string; sha: string };
      if (state.refs.has(body.ref)) {
        return jsonRes(422, { message: "Reference already exists" });
      }
      state.refs.set(body.ref, body.sha);
      return jsonRes(201, { ref: body.ref, object: { sha: body.sha } });
    }

    const refPathMatch = sub.match(/^\/git\/refs\/(.+)$/);
    if (refPathMatch) {
      const ref = decodeRefPath(refPathMatch[1] ?? "");
      if (req.method === "PATCH") {
        const body = req.body as { sha: string };
        state.refs.set(ref, body.sha);
        return jsonRes(200, { ref, object: { sha: body.sha } });
      }
      if (req.method === "DELETE") {
        if (!state.refs.has(ref)) {
          return jsonRes(422, { message: "Reference does not exist" });
        }
        state.refs.delete(ref);
        return textRes(204, "");
      }
    }

    const matchingRefsMatch = sub.match(/^\/git\/matching-refs\/(.+)$/);
    if (matchingRefsMatch && req.method === "GET") {
      const prefix = decodeRefPath(matchingRefsMatch[1] ?? "");
      const matching = [...state.refs.entries()]
        .filter(([ref]) => ref.startsWith(prefix))
        .map(([ref, sha]) => ({ ref, object: { sha } }));
      const { page, link } = paginate(matching, query, u.origin, u.pathname);
      return jsonRes(200, page, link ? { link } : {});
    }

    return jsonRes(404, { message: `Unhandled ${req.method} ${u.pathname}` });
  }

  function normalizeHeaders(init?: RequestInit["headers"]): Record<string, string> {
    const out: Record<string, string> = {};
    if (!init) return out;
    if (init instanceof Headers) {
      for (const [k, v] of init) out[k.toLowerCase()] = v;
    } else if (Array.isArray(init)) {
      for (const [k, v] of init) out[k.toLowerCase()] = v;
    } else {
      for (const [k, v] of Object.entries(init)) out[k.toLowerCase()] = String(v);
    }
    return out;
  }

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = normalizeHeaders(init?.headers);
    let body: unknown;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const res = handle({ method, url, headers, body });
    const nullBody = res.status === 204 || res.status === 304;
    return new Response(nullBody ? null : res.body, { status: res.status, headers: res.headers });
  };

  async function listen(): Promise<{ url: string; close(): Promise<void> }> {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let body: unknown;
        if (raw !== "") {
          try {
            body = JSON.parse(raw);
          } catch {
            body = raw;
          }
        }
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.headers))
          headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : (v ?? "");
        const host = headers.host ?? "127.0.0.1";
        const url = `http://${host}${req.url ?? "/"}`;
        const result = handle({ method: req.method ?? "GET", url, headers, body });
        res.writeHead(result.status, result.headers);
        res.end(result.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}`,
      close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
    };
  }

  return { fetch: fakeFetch, state, listen };
}
