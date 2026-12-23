import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isLayerViewed, pruneViewed, readViewed, writeViewed } from "../src/shared/viewed.ts";
import { clearChrome, type FakeChrome, installChrome } from "./helpers/chrome.ts";

describe("isLayerViewed", () => {
  it("is true only when every hunk is viewed", () => {
    expect(isLayerViewed(["a", "b"], new Set(["a", "b"]))).toBe(true);
    expect(isLayerViewed(["a", "b"], new Set(["a"]))).toBe(false);
  });

  it("is false for an empty hunk list", () => {
    expect(isLayerViewed([], new Set(["a"]))).toBe(false);
  });
});

describe("pruneViewed", () => {
  it("dedupes and drops ids outside the current artifact", () => {
    expect(pruneViewed(["a", "a", "b", "x"], new Set(["a", "b"]))).toEqual(["a", "b"]);
  });
});

describe("viewed storage", () => {
  let fake: FakeChrome;
  beforeEach(() => {
    fake = installChrome();
  });
  afterEach(() => {
    clearChrome();
  });

  it("writes pruned ids to sync and reads them back", async () => {
    await writeViewed("viewed:k", ["a", "b", "a", "x"], new Set(["a", "b"]));
    expect(fake.storage.sync.store.get("viewed:k")).toEqual(["a", "b"]);
    expect(await readViewed("viewed:k")).toEqual(["a", "b"]);
  });

  it("falls back to local storage when sync is unavailable", async () => {
    fake.storage.sync.failSet = true;
    await writeViewed("viewed:k", ["a"], new Set(["a"]));
    expect(fake.storage.local.store.get("viewed:k")).toEqual(["a"]);
    fake.storage.sync.failGet = true;
    expect(await readViewed("viewed:k")).toEqual(["a"]);
  });

  it("returns an empty array when nothing is stored", async () => {
    expect(await readViewed("viewed:missing")).toEqual([]);
  });
});
