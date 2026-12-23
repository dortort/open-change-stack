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
vi.mock("react-dom/client", () => ({
  createRoot: vi.fn(() => ({ render: vi.fn(), unmount: vi.fn() })),
}));
vi.mock("../src/ui/App.tsx", () => ({ App: () => null }));

import { createHost } from "../src/content/host.ts";
import { PrController } from "../src/content/index.ts";
import { decodeEnvelope, findEnvelope } from "../src/content/loader.ts";
import { rpc } from "../src/content/rpc-client.ts";
import { injectTab } from "../src/content/tab.ts";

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

beforeEach(() => {
  vi.clearAllMocks();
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
    const d = deferred<ChangeStackArtifactV1 | null>();
    vi.mocked(decodeEnvelope).mockReturnValue(d.promise);

    const controller = new PrController({ owner: "a", repo: "a", number: 1 });
    void controller.start();
    await flush();
    controller.dispose();
    d.resolve(ARTIFACT);
    await flush();

    expect(injectTab).not.toHaveBeenCalled();
  });

  it("open(): a disposed controller does not mount the workspace after auth.status resolves", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue(ARTIFACT);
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

  it("open(): a live controller does mount the workspace (control)", async () => {
    window.location.hash = "#changestack/overview";
    vi.mocked(findEnvelope).mockResolvedValue(ENVELOPE);
    vi.mocked(decodeEnvelope).mockResolvedValue(ARTIFACT);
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
