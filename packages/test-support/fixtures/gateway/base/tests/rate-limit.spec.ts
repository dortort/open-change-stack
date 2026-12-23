import { describe, expect, it } from "vitest";
import { defaultPolicy, isAllowed } from "../src/limiter/policy.ts";

describe("rate limit", () => {
  it("allows under the max", () => {
    expect(isAllowed(50, defaultPolicy)).toBe(true);
  });
});
