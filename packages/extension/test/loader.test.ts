import type { ChangeStackArtifactV1, TransportEnvelope } from "@open-changestack/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthStatus } from "../src/shared/rpc.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));
vi.mock("../src/shared/hydrate.ts", () => ({
  hydrate: () => ({ layers: [], remaining: [], staleIds: [] }),
  mapThreads: () => [],
}));
vi.mock("../src/shared/search.ts", () => ({ buildSearchDocs: () => [] }));
vi.mock("../src/shared/viewed.ts", () => ({ readViewed: async () => [] }));
vi.mock("../src/shared/drafts.ts", () => ({ readDrafts: async () => [] }));

import { loadWorkspace } from "../src/content/loader.ts";

const ENVELOPE = { mode: "inline", v: "1.0", sha: "sha_a", encoding: "gzip+base64", data: "x" } as TransportEnvelope;
const ARTIFACT = {
  snapshot: { head_sha: "sha_a" },
  findings: [],
  semantic_moves: [],
  cohorts: [],
  layers: [],
} as unknown as ChangeStackArtifactV1;
const COORDS = { owner: "a", repo: "b", number: 1 };
const DIFF = "diff --git a/x.ts b/x.ts\nindex 1111111..2222222 100644\n--- a/x.ts\n+++ b/x.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n";
const SIGNED_IN: AuthStatus = { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" };

beforeEach(() => {
  rpcMock.mockReset();
});

describe("loadWorkspace submit gating (contract 5.8)", () => {
  it("falls back to gh.pull's node id for pullRequestId when gh.prState fails", async () => {
    rpcMock.mockImplementation(async (req: { type: string }) => {
      switch (req.type) {
        case "gh.diff":
          return { ok: true, data: { text: DIFF } };
        case "gh.prState":
          return { ok: false, error: { code: "GRAPHQL", message: "boom" } };
        case "gh.pull":
          return { ok: true, data: { headSha: "sha_a", baseSha: "base", nodeId: "PR_node_42" } };
        default:
          return { ok: true, data: {} };
      }
    });
    const outcome = await loadWorkspace(COORDS, ENVELOPE, ARTIFACT, SIGNED_IN);
    expect(outcome.kind).toBe("ready");
    if (outcome.kind !== "ready") return;
    expect(outcome.data.pullRequestId).toBe("PR_node_42");
    expect(outcome.data.stale).toBe(false);
  });

  it("keeps the pullRequestId from gh.prState when it succeeds", async () => {
    rpcMock.mockImplementation(async (req: { type: string }) => {
      switch (req.type) {
        case "gh.diff":
          return { ok: true, data: { text: DIFF } };
        case "gh.prState":
          return { ok: true, data: { headSha: "sha_a", threads: [], pullRequestId: "PR_from_state" } };
        default:
          return { ok: true, data: {} };
      }
    });
    const outcome = await loadWorkspace(COORDS, ENVELOPE, ARTIFACT, SIGNED_IN);
    expect(outcome.kind).toBe("ready");
    if (outcome.kind !== "ready") return;
    expect(outcome.data.pullRequestId).toBe("PR_from_state");
  });
});
