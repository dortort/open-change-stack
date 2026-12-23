import { describe, expect, it } from "vitest";
import { formatRoute, parseRoute, type Route } from "../src/content/router.ts";

describe("parseRoute", () => {
  it("returns null for non-changestack hashes", () => {
    expect(parseRoute("#issues")).toBeNull();
    expect(parseRoute("#changestackery")).toBeNull();
    expect(parseRoute("")).toBeNull();
  });

  it("treats bare #changestack as overview", () => {
    expect(parseRoute("#changestack")).toEqual({ view: "overview", sha: null });
    expect(parseRoute("#changestack/overview")).toEqual({ view: "overview", sha: null });
  });

  it("parses a layer route and lowercases sha and hunk", () => {
    const route = parseRoute("#changestack/layer/layer-2?sha=ABCDEF1&hunk=H_ABCDEF012345");
    expect(route).toEqual({ view: "layer", layerId: "layer-2", sha: "abcdef1", hunk: "h_abcdef012345" });
  });

  it("ignores malformed sha and hunk values", () => {
    const route = parseRoute("#changestack/layer/layer-1?sha=zzz&hunk=nope");
    expect(route).toEqual({ view: "layer", layerId: "layer-1", sha: null, hunk: null });
  });

  it("accepts a full 40-char sha and decodes the layer id", () => {
    const sha = "a".repeat(40);
    const route = parseRoute(`#changestack/layer/client-remaining?sha=${sha}`);
    expect(route).toEqual({ view: "layer", layerId: "client-remaining", sha, hunk: null });
  });

  it("decodes percent-encoded layer ids", () => {
    const route = parseRoute("#changestack/layer/layer%2Fweird");
    expect(route).toEqual({ view: "layer", layerId: "layer/weird", sha: null, hunk: null });
  });

  it("falls back to overview for an empty layer id", () => {
    expect(parseRoute("#changestack/layer/")).toEqual({ view: "overview", sha: null });
  });
});

describe("formatRoute", () => {
  it("round-trips through parseRoute", () => {
    const routes: Route[] = [
      { view: "overview", sha: null },
      { view: "overview", sha: "abcdef1" },
      { view: "layer", layerId: "layer-2", sha: "abc1234", hunk: "h_0123456789ab" },
      { view: "layer", layerId: "client-remaining", sha: null, hunk: null },
    ];
    for (const route of routes) {
      expect(parseRoute(formatRoute(route))).toEqual(route);
    }
  });

  it("lowercases sha and hunk in the output", () => {
    const formatted = formatRoute({ view: "layer", layerId: "layer-1", sha: "ABCDEF1", hunk: "H_ABCDEF012345" });
    expect(formatted).toBe("#changestack/layer/layer-1?sha=abcdef1&hunk=h_abcdef012345");
  });

  it("encodes layer ids with reserved characters", () => {
    const formatted = formatRoute({ view: "layer", layerId: "layer/weird", sha: null, hunk: null });
    expect(formatted).toBe("#changestack/layer/layer%2Fweird");
    expect(parseRoute(formatted)).toEqual({ view: "layer", layerId: "layer/weird", sha: null, hunk: null });
  });
});
