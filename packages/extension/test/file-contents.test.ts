import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearChrome, type FakeChrome, installChrome } from "./helpers/chrome.ts";

const rpcMock = vi.fn();
vi.mock("../src/content/rpc-client.ts", () => ({ rpc: (req: unknown) => rpcMock(req) }));

import { fetchFileLines } from "../src/content/file-contents.ts";

const COORDS = { owner: "a", repo: "b", number: 1 };

function okText(text: string) {
  return async () => ({ ok: true, data: { text } });
}

function countFor(path: string): number {
  return rpcMock.mock.calls.filter((c) => (c[0] as { path: string }).path === path).length;
}

beforeEach(() => {
  rpcMock.mockReset();
});

describe("fetchFileLines caching", () => {
  it("memoizes a successful fetch so a repeat for the same key hits the cache", async () => {
    rpcMock.mockImplementation(okText("one\ntwo\n"));
    const first = await fetchFileLines(COORDS, "refhit1", "p/hit.ts");
    const second = await fetchFileLines(COORDS, "refhit1", "p/hit.ts");
    expect(first).toEqual({ ok: true, lines: ["one", "two"] });
    expect(second).toEqual(first);
    expect(countFor("p/hit.ts")).toBe(1);
  });

  it("evicts a failed promise so a later retry can succeed", async () => {
    rpcMock.mockImplementationOnce(async () => ({ ok: false, error: { code: "HTTP", message: "boom" } }));
    const failed = await fetchFileLines(COORDS, "reffail", "p/fail.ts");
    expect(failed).toEqual({ ok: false, reason: "unavailable" });
    rpcMock.mockImplementation(okText("after\n"));
    const retry = await fetchFileLines(COORDS, "reffail", "p/fail.ts");
    expect(retry).toEqual({ ok: true, lines: ["after"] });
    expect(countFor("p/fail.ts")).toBe(2);
  });

  it("evicts the least-recently-used entry past 64", async () => {
    rpcMock.mockImplementation(okText("x\n"));
    await fetchFileLines(COORDS, "lru", "A");
    for (let i = 0; i < 64; i++) await fetchFileLines(COORDS, "lru", `k${i}`);
    expect(countFor("A")).toBe(1);
    await fetchFileLines(COORDS, "lru", "A");
    expect(countFor("A")).toBe(2);
  });
});

describe("fetchFileLines line splitting", () => {
  it("drops the trailing empty element from a final newline", async () => {
    rpcMock.mockImplementation(okText("a\nb\nc\n"));
    expect(await fetchFileLines(COORDS, "refnl", "p/nl.ts")).toEqual({ ok: true, lines: ["a", "b", "c"] });
  });

  it("splits CRLF line endings", async () => {
    rpcMock.mockImplementation(okText("a\r\nb\r\nc"));
    expect(await fetchFileLines(COORDS, "refcrlf", "p/crlf.ts")).toEqual({ ok: true, lines: ["a", "b", "c"] });
  });

  it("maps a too-large refusal to the too-large reason", async () => {
    rpcMock.mockImplementation(async () => ({ ok: false, error: { code: "HTTP", message: "file too large" } }));
    expect(await fetchFileLines(COORDS, "refbig", "p/big.ts")).toEqual({ ok: false, reason: "too-large" });
  });
});

describe("fetchFileLines never touches chrome.storage", () => {
  let chrome: FakeChrome;
  beforeEach(() => {
    chrome = installChrome();
  });

  it("writes to no storage area", async () => {
    const localSet = vi.spyOn(chrome.storage.local, "set");
    const syncSet = vi.spyOn(chrome.storage.sync, "set");
    const sessionSet = vi.spyOn(chrome.storage.session, "set");
    rpcMock.mockImplementation(okText("a\n"));
    await fetchFileLines(COORDS, "refstore", "p/store.ts");
    expect(localSet).not.toHaveBeenCalled();
    expect(syncSet).not.toHaveBeenCalled();
    expect(sessionSet).not.toHaveBeenCalled();
    clearChrome();
  });
});
