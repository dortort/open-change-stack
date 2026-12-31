import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildInlineEnvelope,
  type ChangeStackArtifactV1,
  encodeArtifact,
  type TransportEnvelope,
} from "@open-changestack/schema";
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

import { decodeEnvelope, loadWorkspace } from "../src/content/loader.ts";

const REF_ENVELOPE = {
  mode: "git-ref",
  v: "1.0",
  sha: "sha_a",
  ref: "refs/changestack/pr-1",
  blob_sha: "blob123",
  size_bytes: 10,
} as unknown as TransportEnvelope;

const ENVELOPE = { mode: "inline", v: "1.0", sha: "sha_a", encoding: "gzip+base64", data: "x" } as TransportEnvelope;
const ARTIFACT = {
  snapshot: { head_sha: "sha_a" },
  findings: [],
  semantic_moves: [],
  cohorts: [],
  layers: [],
} as unknown as ChangeStackArtifactV1;
const COORDS = { owner: "a", repo: "b", number: 1 };
const DIFF =
  "diff --git a/x.ts b/x.ts\nindex 1111111..2222222 100644\n--- a/x.ts\n+++ b/x.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n";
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

  it("keeps the pullRequestId from gh.prState when it succeeds (sanity)", async () => {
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
    if (outcome.kind !== "ready") throw new Error("expected ready");
    expect(outcome.data.pullRequestId).toBe("PR_from_state");
  });
});

describe("loadWorkspace exposes the parsed diff files (AA67 i)", () => {
  it("includes files alongside the manifest in the ready data", async () => {
    rpcMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === "gh.diff") return { ok: true, data: { text: DIFF } };
      if (req.type === "gh.prState") return { ok: true, data: { headSha: "sha_a", threads: [], pullRequestId: "PR" } };
      return { ok: true, data: {} };
    });
    const outcome = await loadWorkspace(COORDS, ENVELOPE, ARTIFACT, SIGNED_IN);
    if (outcome.kind !== "ready") throw new Error("expected ready");
    expect(outcome.data.files.map((f) => f.path)).toEqual(["x.ts"]);
  });
});

describe("loadWorkspace fails closed on an unmappable live diff (I1)", () => {
  const DUP_DIFF =
    "diff --git a/d.ts b/d.ts\n--- a/d.ts\n+++ b/d.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n@@ -1,1 +1,1 @@\n-a\n+b\n";

  it("I1: a live diff with a duplicate hunk id shows the error panel and no layers", async () => {
    rpcMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === "gh.diff") return { ok: true, data: { text: DUP_DIFF } };
      return { ok: true, data: {} };
    });
    const outcome = await loadWorkspace(COORDS, ENVELOPE, ARTIFACT, SIGNED_IN);
    expect(outcome.kind).toBe("error");
    if (outcome.kind !== "error") return;
    expect(outcome.message).toBe("This diff cannot be mapped safely.");
    expect(outcome.signIn).toBe(false);
    expect("data" in outcome).toBe(false);
  });
});

describe("decodeEnvelope rejects an artifact that belongs to another pull request (AA20)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const artifact = JSON.parse(
    readFileSync(join(here, "..", "..", "test-support", "fixtures", "sample.artifact.json"), "utf8"),
  ) as ChangeStackArtifactV1;

  async function inlineEnvelope(): Promise<TransportEnvelope> {
    const enc = await encodeArtifact(artifact);
    return buildInlineEnvelope(artifact.snapshot.head_sha, enc.data);
  }

  it("accepts the artifact when repo and pr_number match the route (control)", async () => {
    const env = await inlineEnvelope();
    const res = await decodeEnvelope({ owner: "acme", repo: "gateway", number: 42 }, env);
    expect(res.kind).toBe("ok");
  });

  it("accepts the artifact when the route owner and repo differ only in case", async () => {
    const env = await inlineEnvelope();
    const res = await decodeEnvelope({ owner: "Acme", repo: "GateWay", number: 42 }, env);
    expect(res.kind).toBe("ok");
  });

  it("rejects the artifact when the route pull-request number differs", async () => {
    const env = await inlineEnvelope();
    const res = await decodeEnvelope({ owner: "acme", repo: "gateway", number: 43 }, env);
    expect(res).toEqual({ kind: "invalid" });
  });

  it("rejects the artifact when the route repository differs", async () => {
    const env = await inlineEnvelope();
    const res = await decodeEnvelope({ owner: "evil", repo: "gateway", number: 42 }, env);
    expect(res).toEqual({ kind: "invalid" });
  });
});

describe("decodeEnvelope distinguishes an unfetchable git-ref blob from a bad payload", () => {
  it("returns unavailable when gh.blob fails for a git-ref envelope", async () => {
    rpcMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === "gh.blob") return { ok: false, error: { code: "UNAUTHENTICATED", message: "no" } };
      return { ok: true, data: {} };
    });
    expect(await decodeEnvelope(COORDS, REF_ENVELOPE)).toEqual({ kind: "unavailable" });
  });

  it("returns invalid when the fetched blob cannot be decoded", async () => {
    rpcMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === "gh.blob") return { ok: true, data: { base64: "not-a-real-gzip-base64-artifact" } };
      return { ok: true, data: {} };
    });
    expect(await decodeEnvelope(COORDS, REF_ENVELOPE)).toEqual({ kind: "invalid" });
  });
});
