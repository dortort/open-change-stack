import type { ChangeStackArtifactV1, TransportEnvelope } from "@open-changestack/schema";
import { act, createElement, useContext } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useWorkspaceActions,
  useWorkspaceEnv,
  type WorkspaceActions,
  WorkspaceActionsContext,
  type WorkspaceEnv,
  WorkspaceEnvContext,
  WorkspaceTestProvider,
} from "../src/ui/workspace-context.tsx";
import { clearChrome, installChrome } from "./helpers/chrome.ts";

const mockCaptured: { actions: WorkspaceActions | null; env: WorkspaceEnv | null; center: HTMLElement | null } = {
  actions: null,
  env: null,
  center: null,
};

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

const writeViewedMock = vi.fn(async () => {});
vi.mock("../src/shared/viewed.ts", async (orig) => {
  const actual = await orig<typeof import("../src/shared/viewed.ts")>();
  return { ...actual, writeViewed: () => writeViewedMock(), readViewed: async () => [] };
});
vi.mock("../src/shared/drafts.ts", () => ({
  readDrafts: async () => [],
  writeDrafts: async () => {},
  clearDrafts: async () => {},
}));

const SHA = "abcdef1234567";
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
  findings: [],
  moves: [],
};
const MODEL = {
  cohorts: [{ order: 1, title: "Cohort", layers: [LAYER] }],
  layers: [LAYER],
  filesByPath: new Map(),
  layerOfHunk: () => null,
};
vi.mock("../src/ui/model.ts", async (orig) => {
  const actual = await orig<typeof import("../src/ui/model.ts")>();
  return { ...actual, buildModel: () => MODEL };
});

vi.mock("../src/ui/CenterPane.tsx", async () => {
  const React = await import("react");
  const ctx = await import("../src/ui/workspace-context.tsx");
  return {
    CenterPane: (props: { containerRef: React.RefObject<HTMLDivElement | null> }) => {
      mockCaptured.actions = ctx.useWorkspaceActions();
      mockCaptured.env = ctx.useWorkspaceEnv();
      return React.createElement("div", {
        ref: (node: HTMLDivElement | null) => {
          props.containerRef.current = node;
          mockCaptured.center = node;
        },
        "data-testid": "mock-center",
      });
    },
  };
});

const loadWorkspaceMock = vi.fn();
vi.mock("../src/content/loader.ts", () => ({ loadWorkspace: (...args: unknown[]) => loadWorkspaceMock(...args) }));

import { App } from "../src/ui/App.tsx";

const ENVELOPE = { mode: "inline", v: "1.0", sha: SHA, encoding: "gzip+base64", data: "x" } as TransportEnvelope;
const ARTIFACT = {
  snapshot: { head_sha: SHA, repo: "a/b", pr_number: 1 },
  findings: [],
  overview: { headline: "h", narrative: "n", risk_level: "low", blast_radius: {} },
  cohorts: [],
  layers: [],
  semantic_moves: [],
} as unknown as ChangeStackArtifactV1;
const COORDS = { owner: "a", repo: "b", number: 1 };

function readyData(liveHeadSha: string | null) {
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
      liveHeadSha,
      stale: false,
      pullRequestId: "PR_1",
      signedIn: true,
      initialViewed: [],
      initialDrafts: [],
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const raf = () => new Promise((r) => setTimeout(r, 40));

let root: Root | null = null;
let container: HTMLElement | null = null;

async function mount(liveHeadSha: string | null = SHA): Promise<void> {
  loadWorkspaceMock.mockResolvedValue(readyData(liveHeadSha));
  rpcMock.mockImplementation(async (req: { type: string }) => {
    if (req.type === "auth.status")
      return { ok: true, data: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" } };
    return { ok: true, data: {} };
  });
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
}

beforeEach(() => {
  installChrome();
  vi.clearAllMocks();
  mockCaptured.actions = null;
  mockCaptured.env = null;
  mockCaptured.center = null;
  window.location.hash = `#changestack/layer/L1?sha=${SHA}`;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  clearChrome();
});

const rawCapture: { actions: unknown; env: unknown } = { actions: "unset", env: "unset" };
const actionsCapture: { current: WorkspaceActions | null } = { current: null };

function ActionsThrower(): null {
  useWorkspaceActions();
  return null;
}
function EnvThrower(): null {
  useWorkspaceEnv();
  return null;
}
function RawReader(): null {
  rawCapture.actions = useContext(WorkspaceActionsContext);
  rawCapture.env = useContext(WorkspaceEnvContext);
  return null;
}
function CaptureActions(): null {
  actionsCapture.current = useWorkspaceActions();
  return null;
}

describe("App provides the workspace contexts", () => {
  it("setHunksViewed updates the set once and persists once through writeViewed", async () => {
    await mount();
    writeViewedMock.mockClear();
    await act(async () => {
      mockCaptured.actions?.setHunksViewed(["h_x"], true);
      await flush();
    });
    expect(writeViewedMock).toHaveBeenCalledTimes(1);
  });

  it("openLayer uses pushState for a new route and focusHunk uses replaceState", async () => {
    await mount();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    await act(async () => {
      mockCaptured.actions?.openLayer("L1", "h_x");
      await flush();
    });
    expect(push).toHaveBeenCalled();
    await act(async () => {
      mockCaptured.actions?.focusHunk("h_x");
      await flush();
    });
    expect(replace).toHaveBeenCalled();
    push.mockRestore();
    replace.mockRestore();
  });

  it("openLayer on the current hunk re-scrolls without pushing a duplicate history entry", async () => {
    await mount();
    await act(async () => {
      mockCaptured.actions?.openLayer("L1", "h_000000000000");
      await flush();
    });
    const push = vi.spyOn(history, "pushState");
    await act(async () => {
      mockCaptured.actions?.openLayer("L1", "h_000000000000");
      await flush();
    });
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it("does not push for a noncanonical hash of the same layer, sha and hunk, and still re-scrolls", async () => {
    await mount();
    const center = mockCaptured.center;
    if (!center) throw new Error("center not captured");
    const el = document.createElement("div");
    el.setAttribute("data-ocs-hunk", "h_000000000000");
    center.appendChild(el);
    window.location.hash = "#changestack/layer/L1?hunk=h_000000000000&sha=ABCDEF1234567&extra=1";
    const push = vi.spyOn(history, "pushState");
    await act(async () => {
      mockCaptured.actions?.openLayer("L1", "h_000000000000");
      await raf();
      await raf();
    });
    expect(push).not.toHaveBeenCalled();
    expect(center.querySelector('[data-ocs-hunk="h_000000000000"]')?.getAttribute("data-pulse")).toBe("1");
    push.mockRestore();
  });

  async function reclickFromHash(hash: string): Promise<{ pushCount: number; pulsed: string | null }> {
    const center = mockCaptured.center;
    if (!center) throw new Error("center not captured");
    const el = document.createElement("div");
    el.setAttribute("data-ocs-hunk", "h_000000000000");
    center.appendChild(el);
    window.location.hash = hash;
    const push = vi.spyOn(history, "pushState");
    await act(async () => {
      mockCaptured.actions?.openLayer("L1", "h_000000000000");
      await raf();
      await raf();
    });
    const pushCount = push.mock.calls.length;
    push.mockRestore();
    return {
      pushCount,
      pulsed: center.querySelector('[data-ocs-hunk="h_000000000000"]')?.getAttribute("data-pulse") ?? null,
    };
  }

  it("treats a 7-character prefix sha as the current route: no push, still scrolls", async () => {
    await mount();
    const result = await reclickFromHash("#changestack/layer/L1?sha=abcdef1&hunk=h_000000000000");
    expect(result.pushCount).toBe(0);
    expect(result.pulsed).toBe("1");
  });

  it("treats a missing sha as the current route: no push, still scrolls", async () => {
    await mount();
    const result = await reclickFromHash("#changestack/layer/L1?hunk=h_000000000000");
    expect(result.pushCount).toBe(0);
    expect(result.pulsed).toBe("1");
  });

  it("pushes once for a different-snapshot sha and still scrolls", async () => {
    await mount();
    const result = await reclickFromHash("#changestack/layer/L1?sha=0000000&hunk=h_000000000000");
    expect(result.pushCount).toBe(1);
    expect(result.pulsed).toBe("1");
  });

  it("scrollToHunk finds an element that appears one frame later", async () => {
    await mount();
    const center = mockCaptured.center;
    if (!center) throw new Error("center not captured");
    await act(async () => {
      mockCaptured.actions?.scrollToHunk("h_late");
      const el = document.createElement("div");
      el.setAttribute("data-ocs-hunk", "h_late");
      el.setAttribute("data-testid", "ocs-hunk-h_late");
      center.appendChild(el);
      await raf();
      await raf();
    });
    expect(center.querySelector('[data-ocs-hunk="h_late"]')?.getAttribute("data-pulse")).toBe("1");
  });

  it("fetchFileLines resolves unavailable when there is no live head sha", async () => {
    await mount(null);
    const result = await mockCaptured.env?.fetchFileLines("src/a.ts");
    expect(result).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("the workspace hooks and raw contexts outside a provider", () => {
  it("throws from useWorkspaceActions and useWorkspaceEnv with no provider", () => {
    const c = document.createElement("div");
    const r = createRoot(c);
    expect(() => act(() => r.render(createElement(ActionsThrower)))).toThrow(/WorkspaceActionsContext/);
    expect(() => act(() => r.render(createElement(EnvThrower)))).toThrow(/WorkspaceEnvContext/);
    act(() => r.unmount());
  });

  it("reads null from the raw contexts outside a provider", () => {
    const c = document.createElement("div");
    const r = createRoot(c);
    rawCapture.actions = "unset";
    rawCapture.env = "unset";
    act(() => r.render(createElement(RawReader)));
    expect(rawCapture.actions).toBeNull();
    expect(rawCapture.env).toBeNull();
    act(() => r.unmount());
  });

  it("WorkspaceTestProvider supplies no-op defaults and overrides", () => {
    const c = document.createElement("div");
    const r = createRoot(c);
    const spy = vi.fn();
    Object.assign(actionsCapture, { current: null });
    act(() =>
      r.render(
        <WorkspaceTestProvider actions={{ scrollToHunk: spy }}>
          <CaptureActions />
        </WorkspaceTestProvider>,
      ),
    );
    expect(() => actionsCapture.current?.openLayer("L1")).not.toThrow();
    actionsCapture.current?.scrollToHunk("h");
    expect(spy).toHaveBeenCalledWith("h");
    act(() => r.unmount());
  });
});
