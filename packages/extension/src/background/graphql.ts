import type { DraftThread, ReviewThread } from "../shared/rpc.ts";

const API_BASE = "https://api.github.com";

export class GraphQlError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.name = "GraphQlError";
    this.status = status;
  }
}

export interface GqlDeps {
  fetchImpl: typeof fetch;
  token: string;
  apiBase?: string;
}

const STATE_QUERY = `query PullRequestState($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) { id headRefOid
    reviewThreads(first: 100, after: $after) { pageInfo { hasNextPage endCursor }
      nodes { id isResolved isOutdated path line startLine diffSide startDiffSide
        comments(first: 50) { nodes { id body createdAt url author { login } } } } } } } }`;

const SUBMIT_MUTATION = `mutation SubmitChangeStackReview($pullRequestId: ID!, $commitOID: GitObjectID!, $event: PullRequestReviewEvent!, $body: String, $threads: [DraftPullRequestReviewThread!]) {
  addPullRequestReview(input: { pullRequestId: $pullRequestId, commitOID: $commitOID, event: $event, body: $body, threads: $threads }) {
    pullRequestReview { id state url submittedAt } } }`;

const REPLY_MUTATION = `mutation ReplyToReviewThread($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) { comment { id url } } }`;

const RESOLVE_MUTATION = `mutation ResolveReviewThread($threadId: ID!) { resolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved } } }`;

const UNRESOLVE_MUTATION = `mutation UnresolveReviewThread($threadId: ID!) { unresolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved } } }`;

async function gql<T>(deps: GqlDeps, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await deps.fetchImpl(`${deps.apiBase ?? API_BASE}/graphql`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${deps.token}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new GraphQlError(`GraphQL request failed (${res.status})`, res.status);
  const payload = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (payload.errors && payload.errors.length > 0) {
    throw new GraphQlError(payload.errors.map((e) => e.message).join("; "), null);
  }
  if (!payload.data) throw new GraphQlError("GraphQL response had no data", null);
  return payload.data;
}

interface RawThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  startLine: number | null;
  diffSide: "LEFT" | "RIGHT";
  startDiffSide: "LEFT" | "RIGHT" | null;
  comments: {
    nodes: Array<{ id: string; body: string; createdAt: string; url: string; author: { login: string } | null }>;
  };
}

interface StateResponse {
  repository: {
    pullRequest: {
      id: string;
      headRefOid: string;
      reviewThreads: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawThread[] };
    } | null;
  } | null;
}

export async function getPrState(
  deps: GqlDeps,
  owner: string,
  repo: string,
  number: number,
): Promise<{ pullRequestId: string; headSha: string; threads: ReviewThread[] }> {
  const threads: ReviewThread[] = [];
  let after: string | null = null;
  let pullRequestId = "";
  let headSha = "";
  for (;;) {
    const data: StateResponse = await gql<StateResponse>(deps, STATE_QUERY, { owner, repo, number, after });
    const pr = data.repository?.pullRequest;
    if (!pr) throw new GraphQlError("Pull request not found", null);
    pullRequestId = pr.id;
    headSha = pr.headRefOid;
    for (const node of pr.reviewThreads.nodes) {
      threads.push({
        id: node.id,
        isResolved: node.isResolved,
        isOutdated: node.isOutdated,
        path: node.path,
        line: node.line,
        startLine: node.startLine,
        diffSide: node.diffSide,
        startDiffSide: node.startDiffSide,
        comments: node.comments.nodes.map((c) => ({
          id: c.id,
          body: c.body,
          author: c.author?.login ?? null,
          createdAt: c.createdAt,
          url: c.url,
        })),
      });
    }
    if (!pr.reviewThreads.pageInfo.hasNextPage) break;
    after = pr.reviewThreads.pageInfo.endCursor;
  }
  return { pullRequestId, headSha, threads };
}

export async function submitReview(
  deps: GqlDeps,
  args: {
    pullRequestId: string;
    commitOID: string;
    event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
    body: string;
    threads: DraftThread[];
  },
): Promise<{ id: string; state: string; url: string; submittedAt: string | null }> {
  const data = await gql<{
    addPullRequestReview: { pullRequestReview: { id: string; state: string; url: string; submittedAt: string | null } };
  }>(deps, SUBMIT_MUTATION, args);
  return data.addPullRequestReview.pullRequestReview;
}

export async function replyThread(
  deps: GqlDeps,
  threadId: string,
  body: string,
): Promise<{ commentId: string; url: string }> {
  const data = await gql<{ addPullRequestReviewThreadReply: { comment: { id: string; url: string } } }>(
    deps,
    REPLY_MUTATION,
    { threadId, body },
  );
  return {
    commentId: data.addPullRequestReviewThreadReply.comment.id,
    url: data.addPullRequestReviewThreadReply.comment.url,
  };
}

export async function setThreadResolved(
  deps: GqlDeps,
  threadId: string,
  resolved: boolean,
): Promise<{ threadId: string; isResolved: boolean }> {
  if (resolved) {
    const data = await gql<{ resolveReviewThread: { thread: { id: string; isResolved: boolean } } }>(
      deps,
      RESOLVE_MUTATION,
      { threadId },
    );
    return { threadId: data.resolveReviewThread.thread.id, isResolved: data.resolveReviewThread.thread.isResolved };
  }
  const data = await gql<{ unresolveReviewThread: { thread: { id: string; isResolved: boolean } } }>(
    deps,
    UNRESOLVE_MUTATION,
    { threadId },
  );
  return { threadId: data.unresolveReviewThread.thread.id, isResolved: data.unresolveReviewThread.thread.isResolved };
}
