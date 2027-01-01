import type { ChangeStackArtifactV1, TransportEnvelope } from "@open-changestack/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/content/loader.ts");
vi.mock("../src/content/rpc-client.ts");
vi.mock("../src/content/tab.ts");
vi.mock("../src/content/github-dom.ts");
vi.mock("../src/content/host.ts", () => ({
  HOST_ID: "ocs-root",
  createHost: vi.fn(() => ({
    root: document.createElement("div"),
    shadow: document.createElement("div"),
    mount: document.createElement("div"),
    setTop: vi.fn(),
    destroy: vi.fn(),
  })),
}));
const hoisted = vi.hoisted(() => ({ renders: [] as Array<{ type: unknown; props: Record<string, unknown> }> }));
vi.mock("react-dom/client", () => ({
  createRoot: vi.fn(() => ({
    render: (el: { type: unknown; props: Record<string, unknown> }) => {
      hoisted.renders.push(el);
    },
    unmount: vi.fn(),
  })),
}));
vi.mock("../src/ui/App.tsx", () => ({ App: () => null }));

import { findTabBar } from "../src/content/github-dom.ts";
import { createHost } from "../src/content/host.ts";
import { PrController } from "../src/content/index.ts";
import { type DecodeResult, decodeEnvelope, findEnvelope } from "../src/content/loader.ts";
import { rpc } from "../src/content/rpc-client.ts";
import { injectTab, removeTab, setTabActive } from "../src/content/tab.ts";
import { App } from "../src/ui/App.tsx";

const ENVELOPE = { mode: "inline", v: "1.0", sha: "sha_a", encoding: "gzip+base64", data: "x" } as TransportEnvelope;
const ARTIFACT = { snapshot: { head_sha: "sha_a" } } as unknown as ChangeStackArtifactV1;

function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// The controller renders the tree wrapped in <Providers>; unwrap one level to the real view.
function lastRender(): { type: unknown; props: Record<string, unknown> } | undefined {
  const el = hoisted.renders.at(-1);
  if (el?.props && "container" in el.props && el.props.children) {
    return el.props.children as { type: unknown; props: Record<string, unknown> };
  }
  return el;
}

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.renders.length = 0;
  window.location.hash = "";
});

describe("PrController cancels pending work after disposal", () => {
  it("start(): a disposed controller does not decode or inject after findEnvelope resolves", async () => {
    const d = deferred<TransportEnvelope | null>();
    vi.mocked(findEnvelope).mockReturnValue(d.promise);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    void controller.start();
    await flush();
    controller.dispose();
    d.resolve(ENVELOPE);
    await flush();

    expect(decodeEnvelope).not.toHaveBeenCalled();
    expect(injectTab).not.toHaveBeenCalled();
  });

  it("start(): a disposed controller does not inject after decodeEnvelope resolves", async () => {
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    const d = deferred<DecodeResult>();
    vi.mocked(decodeEnvelope).mockReturnValue(d.promise);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    void controller.start();
    await flush();
    controller.dispose();
    d.resolve({ kind: "ok", artifact: ARTIFACT });
    await flush();

    expect(injectTab).not.toHaveBeenCalled();
  });

  it("open(): a disposed controller does not mount the workspace after auth.status resolves", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    const d = deferred<ReturnType<typeof rpc> extends Promise<infer R> ? R : never>();
    vi.mocked(rpc).mockReturnValue(d.promise as ReturnType<typeof rpc>);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    void controller.start();
    await flush();
    expect(injectTab).toHaveBeenCalledTimes(1); // the tab is injected before open() awaits
    expect(rpc).toHaveBeenCalledWith({ type: "auth.status" });

    controller.dispose();
    d.resolve({ ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } } as never);
    await flush();

    expect(createHost).not.toHaveBeenCalled();
  });

  it("dispose after open restores the native tab handoff (setTabActive(false)) and removes the injected tab (AA69 teardown)", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: false, login: null, scopes: [], kind: null },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(setTabActive).toHaveBeenCalledWith(true);

    controller.dispose();
    expect(setTabActive).toHaveBeenLastCalledWith(false);
    expect(removeTab).toHaveBeenCalled();
  });

  it("reactivates the tab when it is reinjected while the workspace is open (AA69)", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: false, login: null, scopes: [], kind: null },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();
    expect(createHost).toHaveBeenCalledTimes(1);

    vi.mocked(injectTab).mockClear();
    vi.mocked(setTabActive).mockClear();
    vi.mocked(findTabBar).mockReturnValue(document.createElement("div"));
    controller.ensureTab();

    expect(injectTab).toHaveBeenCalled();
    expect(setTabActive).toHaveBeenCalledWith(true);
  });

  it("hands the tab back on pagehide without unmounting, and re-handoffs on pageshow (AA69)", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: false, login: null, scopes: [], kind: null },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();
    const host = vi.mocked(createHost).mock.results[0]?.value as { destroy: ReturnType<typeof vi.fn> };

    vi.mocked(setTabActive).mockClear();
    controller.handBackTab();
    expect(setTabActive).toHaveBeenCalledWith(false);
    expect(host.destroy).not.toHaveBeenCalled();

    vi.mocked(setTabActive).mockClear();
    controller.reassertTab();
    expect(setTabActive).toHaveBeenCalledWith(true);
  });

  it("open(): a live controller does mount the workspace (control)", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: false, login: null, scopes: [], kind: null },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();

    expect(createHost).toHaveBeenCalledTimes(1);
  });
});

describe("PrController does not trust the live DOM for a route-change controller (AA20)", () => {
  const STALE = {
    mode: "inline",
    v: "1.0",
    sha: "sha_prev",
    encoding: "gzip+base64",
    data: "prev",
  } as TransportEnvelope;
  const STALE_BLOB = {
    mode: "git-ref",
    v: "1.0",
    sha: "sha_prev",
    ref: "refs/changestack/pr-1",
    blob_sha: "blobprev",
    size_bytes: 10,
  } as unknown as TransportEnvelope;
  const FRESH = {
    mode: "inline",
    v: "1.0",
    sha: "sha_curr",
    encoding: "gzip+base64",
    data: "curr",
  } as TransportEnvelope;
  const FRESH_ARTIFACT = { snapshot: { head_sha: "sha_curr" } } as unknown as ChangeStackArtifactV1;

  it("skips the DOM read and injects the authoritative payload for a route-change controller", async () => {
    vi.mocked(findEnvelope).mockImplementation(async (_coords, opts?: { skipDom?: boolean }) =>
      opts?.skipDom ? FRESH : STALE,
    );
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: FRESH_ARTIFACT });

    const controller = new PrController({ owner: "a", repo: "a", number: 2 }, false);
    await controller.start();
    await flush();

    expect(findEnvelope).toHaveBeenCalledTimes(1);
    expect(vi.mocked(findEnvelope).mock.calls[0]?.[1]).toEqual({ skipDom: true });
    expect(injectTab).toHaveBeenCalledWith("sha_curr");
    expect(injectTab).not.toHaveBeenCalledWith("sha_prev");
  });

  it("shows no tab or error workspace when the new PR has no payload, even though the stale DOM holds a blob envelope whose fetch fails", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockImplementation(async (_coords, opts?: { skipDom?: boolean }) =>
      opts?.skipDom ? null : STALE_BLOB,
    );
    // the stale blob envelope would decode "unavailable" once its gh.blob fetch fails, but it must never be read
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "unavailable" });

    const controller = new PrController({ owner: "a", repo: "a", number: 2 }, false);
    await controller.start();
    await flush();

    expect(decodeEnvelope).not.toHaveBeenCalled();
    expect(injectTab).not.toHaveBeenCalled();
    expect(createHost).not.toHaveBeenCalled();
  });

  it("an initial-load controller still reads the DOM (fast path)", async () => {
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();

    expect(findEnvelope).toHaveBeenCalledTimes(1);
    expect(vi.mocked(findEnvelope).mock.calls[0]?.[1]).toEqual({ skipDom: false });
    expect(injectTab).toHaveBeenCalledWith("sha_a");
  });
});

describe("PrController does not mount after the user leaves the workspace hash", () => {
  it("open(): aborts the mount when the hash is cleared while auth.status is in flight", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    const d = deferred<ReturnType<typeof rpc> extends Promise<infer R> ? R : never>();
    vi.mocked(rpc).mockReturnValue(d.promise as ReturnType<typeof rpc>);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    void controller.start();
    await flush();
    expect(rpc).toHaveBeenCalledWith({ type: "auth.status" });

    window.location.hash = "";
    d.resolve({ ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } } as never);
    await flush();

    expect(createHost).not.toHaveBeenCalled();
  });

  it("openError(): aborts the error mount when the hash is cleared while auth.status is in flight", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "unavailable" });
    const d = deferred<ReturnType<typeof rpc> extends Promise<infer R> ? R : never>();
    vi.mocked(rpc).mockReturnValue(d.promise as ReturnType<typeof rpc>);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    void controller.start();
    await flush();
    expect(injectTab).toHaveBeenCalledWith("sha_a");

    window.location.hash = "";
    d.resolve({ ok: true, data: { signedIn: false, login: null, scopes: [], kind: null } } as never);
    await flush();

    expect(createHost).not.toHaveBeenCalled();
  });
});

describe("PrController surfaces an unfetchable git-ref payload", () => {
  it("injects the tab and mounts the error view when the blob is unavailable", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "unavailable" });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: false, login: null, scopes: [], kind: null },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();

    expect(injectTab).toHaveBeenCalledWith("sha_a");
    expect(createHost).toHaveBeenCalledTimes(1);
    const el = lastRender();
    expect(el?.type).not.toBe(App);
    expect(typeof el?.props.onRetry).toBe("function");
  });

  it("injects nothing when the payload is invalid", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "invalid" });

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();

    expect(injectTab).not.toHaveBeenCalled();
    expect(createHost).not.toHaveBeenCalled();
  });

  it("retries the decode and mounts the workspace once the blob becomes available", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope)
      .mockResolvedValueOnce({ kind: "unavailable" })
      .mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();
    expect(createHost).toHaveBeenCalledTimes(1);

    const errorEl = lastRender();
    if (!errorEl) throw new Error("expected an error view render");
    const recovered = await (errorEl.props.onRetry as () => Promise<boolean>)();
    await flush();

    expect(recovered).toBe(true);
    expect(createHost).toHaveBeenCalledTimes(2);
    expect(lastRender()?.type).toBe(App);
  });

  it("keeps the error view and allows another retry when the blob is still unavailable", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue({ kind: "unavailable" });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();
    expect(createHost).toHaveBeenCalledTimes(1);

    const errorEl = lastRender();
    if (!errorEl) throw new Error("expected an error view render");
    const retry = errorEl.props.onRetry as () => Promise<boolean>;

    expect(await retry()).toBe(false);
    await flush();
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(lastRender()?.type).not.toBe(App);

    expect(await retry()).toBe(false);
    expect(vi.mocked(decodeEnvelope)).toHaveBeenCalledTimes(3);
  });

  it("re-decodes and mounts the workspace when the error workspace is reopened", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope)
      .mockResolvedValueOnce({ kind: "unavailable" })
      .mockResolvedValue({ kind: "ok", artifact: ARTIFACT });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(lastRender()?.type).not.toBe(App);

    window.location.hash = "";
    controller.onHashChange();
    await flush();

    window.location.hash = "#changestack/overview";
    controller.onHashChange();
    await flush();

    expect(lastRender()?.type).toBe(App);
  });

  it("shows nothing and drops the tab when a retry returns an invalid payload", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValueOnce({ kind: "unavailable" }).mockResolvedValue({ kind: "invalid" });
    vi.mocked(rpc).mockResolvedValue({
      ok: true,
      data: { signedIn: true, login: "octocat", scopes: ["repo"], kind: "oauth" },
    } as never);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    await controller.start();
    await flush();

    const errorEl = lastRender();
    if (!errorEl) throw new Error("expected an error view render");
    expect(await (errorEl.props.onRetry as () => Promise<boolean>)()).toBe(false);
    await flush();

    expect(removeTab).toHaveBeenCalled();
    expect(lastRender()?.type).not.toBe(App);
  });
});
