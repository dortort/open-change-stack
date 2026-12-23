// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "../src/shared/sanitize.ts";

describe("sanitizeSvg", () => {
  it("keeps the svg root and text labels", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g class="node"><text>RedisStore</text></g></svg>';
    const out = sanitizeSvg(svg);
    expect(out).toContain("<svg");
    expect(out).toContain("RedisStore");
  });

  it("strips script, iframe, form and style tags", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><style>.x{fill:red}</style><script>alert(1)</script><iframe></iframe><form></form><text>ok</text></svg>';
    const out = sanitizeSvg(svg);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<iframe");
    expect(out).not.toContain("<form");
    expect(out).not.toContain("<style");
    expect(out).toContain("ok");
  });

  it("strips inline event handler attributes", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"><rect onclick="evil()" /></svg>';
    const out = sanitizeSvg(svg);
    expect(out).not.toMatch(/onload/i);
    expect(out).not.toMatch(/onclick/i);
  });
});
