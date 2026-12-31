import type { ChangeStackArtifactV1, Finding, TransportEnvelope } from "@open-changestack/schema";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Draft } from "../src/shared/storage-keys.ts";
import { clearChrome, installChrome } from "./helpers/chrome.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

const writeDraftsMock = vi.fn<(key: string, drafts: Draft[]) => Promise<void>>(async () => {});
const clearDraftsMock = vi.fn<(key: string) => Promise<void>>(async () => {});
vi.mock("../src/shared/drafts.ts", () => ({
  writeDrafts: (key: string, drafts: Draft[]) => writeDraftsMock(key, drafts),
  clearDrafts: (key: string) => clearDraftsMock(key),
  readDrafts: async () => [] as Draft[],
}));
vi.mock("../src/shared/viewed.ts", async (orig) => {
  const actual = await orig<typeof import("../src/shared/viewed.ts")>();
  return { ...actual, writeViewed: async () => {}, readViewed: async () => [] };
});

const SHA = "abcdef1234567";

const FINDING: Finding = {
  id: "F1",
  severity: "minor",
  category: "correctness",
  title: "finding title",
  explanation: "finding explanation",
  location: { file: "x.ts", side: "RIGHT", start_line: 1, end_line: 1 },
  layer_id: "L1",
} as unknown as Finding;

const LAYER = {
  id: "L1",
  cohortId: "C1",
  order: 1,
  title: "Layer One",
  rationale: "why",
  risk: "low" as const,
  isGenerated: false,
  isVirtual: false,
  diagram: null,
  files: [],
  hunks: [],
  stats: { files: 0, additions: 0, deletions: 0 },
  findings: [FINDING],
  moves: [],
};
const MODEL = {
  cohorts: [{ id: "C1", order: 1, title: "Cohort", layers: [LAYER] }],
  layers: [LAYER],
  filesByPath: new Map(),
  layerOfHunk: () => null,
  findings: [FINDING],
};

vi.mock("../src/ui/model.ts", async (orig) => {
  const actual = await orig<typeof import("../src/ui/model.ts")>();
  return { ...actual, buildModel: () => MODEL };
});

const loadWorkspaceMock = vi.fn();
vi.mock("../src/content/loader.ts", () => ({ loadWorkspace: (...args: unknown[]) => loadWorkspaceMock(...args) }));

import { App } from "../src/ui/App.tsx";

const ENVELOPE = { mode: "inline", v: "1.0", sha: SHA, encoding: "gzip+base64", data: "x" } as TransportEnvelope;
const ARTIFACT = {
  snapshot: { head_sha: SHA, repo: "a/b", pr_number: 1 },
  findings: [FINDING],
  overview: { headline: "h", narrative: "n", risk_level: "low", blast_radius: {} },
  cohorts: [],
  layers: [],
  semantic_moves: [],
} as unknown as ChangeStackArtifactV1;

const COORDS = { owner: "a", repo: "b", number: 1 };
const INITIAL_DRAFT: Draft = {
  id: "d0",
  hunkId: "",
  layerId: "L1",
  path: "x.ts",
  side: "RIGHT",
  startLine: 1,
  endLine: 1,
  body: "initial",
  suggestion: null,
  findingId: null,
  createdAt: "2026-01-01T00:00:00Z",
};

function readyData() {
  return {
    kind: "ready" as const,
    data: {
      coords: COORDS,
      envelope: ENVELOPE,
      artifact: ARTIFACT,
      manifest: {},
      files: [],
      hydration: { layers: [], remaining: [], staleIds: [] },
      threads: [],
      mappedThreads: [],
      searchDocs: [],
      liveHeadSha: SHA,
      stale: false,
      pullRequestId: "PR_1",
      signedIn: true,
      initialViewed: [],
      initialDrafts: [INITIAL_DRAFT],
    },
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

let root: Root | null = null;
let container: HTMLElement | null = null;

beforeEach(() => {
  installChrome();
  vi.clearAllMocks();
  window.location.hash = `#changestack/layer/L1?sha=${SHA}`;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  clearChrome();
});

function q<T extends HTMLElement>(testid: string): T | null {
  return container?.querySelector<T>(`[data-testid="${testid}"]`) ?? null;
}

describe("Workspace submit preserves drafts queued while a submit is in flight (contract 5.8)", () => {
  it("keeps a draft added during the request and does not clear it on success", async () => {
    const submitGate = deferred<{ ok: true; data: unknown }>();
    rpcMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === "auth.status") {
        return { ok: true, data: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" } };
      }
      if (req.type === "gh.submitReview") return submitGate.promise;
      return { ok: true, data: {} };
    });
    loadWorkspaceMock.mockResolvedValue(readyData());

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        createElement(App, {
          coords: COORDS,
          envelope: ENVELOPE,
          artifact: ARTIFACT,
          initialAuth: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" },
          onExit: () => {},
        }),
      );
    });
    await act(async () => {
      await flush();
    });

    expect(q("ocs-draft-count")?.textContent).toBe("Drafts: 1");

    await act(async () => {
      q("ocs-submit")?.click();
      await flush();
    });

    // a draft is queued from a finding while the submit request is still pending
    await act(async () => {
      q("ocs-queue-F1")?.click();
      await flush();
    });
    expect(q("ocs-draft-count")?.textContent).toBe("Drafts: 2");

    await act(async () => {
      submitGate.resolve({ ok: true, data: { id: "PRR", state: "COMMENTED", url: "u", submittedAt: null } });
      await flush();
    });

    // the mid-flight draft survives; only the submitted draft is removed
    expect(q("ocs-draft-count")?.textContent).toBe("Drafts: 1");
    expect(clearDraftsMock).not.toHaveBeenCalled();
    const lastWrite = writeDraftsMock.mock.calls.at(-1);
    expect(lastWrite?.[1].map((d) => d.findingId)).toEqual(["F1"]);
  });
});
