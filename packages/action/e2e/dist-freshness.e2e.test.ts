import { describe, expect, test } from "vitest";
import { distFreshness } from "./harness.ts";

describe("action e2e: dist freshness guard", () => {
  test("a missing dist entry is reported missing", () => {
    expect(distFreshness(null, 100)).toBe("missing");
  });

  test("a dist entry older than its newest source is stale", () => {
    expect(distFreshness(100, 200)).toBe("stale");
  });

  test("a dist entry at or after its newest source is fresh", () => {
    expect(distFreshness(200, 100)).toBe("fresh");
    expect(distFreshness(100, 100)).toBe("fresh");
  });
});
