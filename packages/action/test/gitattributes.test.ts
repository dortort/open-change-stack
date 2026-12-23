import { gatewayIsLinguistGenerated, readFixture } from "@open-changestack/test-support";
import { describe, expect, it } from "vitest";
import { linguistGeneratedMatcher } from "../src/gitattributes.ts";

describe("linguistGeneratedMatcher", () => {
  it("treats a null .gitattributes as never generated", () => {
    const m = linguistGeneratedMatcher(null);
    expect(m("anything.ts")).toBe(false);
  });

  it("matches a basename pattern at any depth", () => {
    const m = linguistGeneratedMatcher("*.min.js linguist-generated");
    expect(m("public/vendor.min.js")).toBe(true);
    expect(m("deeply/nested/a.min.js")).toBe(true);
    expect(m("a.js")).toBe(false);
  });

  it("anchors a pattern that contains a slash to the repository root", () => {
    const m = linguistGeneratedMatcher("src/generated/** linguist-generated");
    expect(m("src/generated/client.ts")).toBe(true);
    expect(m("vendor/src/generated/client.ts")).toBe(false);
  });

  it("strips a leading slash when anchoring", () => {
    const m = linguistGeneratedMatcher("/dist/** linguist-generated");
    expect(m("dist/bundle.js")).toBe(true);
    expect(m("packages/dist/bundle.js")).toBe(false);
  });

  it("honours linguist-generated=true and =false", () => {
    expect(linguistGeneratedMatcher("gen/** linguist-generated=true")("gen/a.ts")).toBe(true);
    expect(linguistGeneratedMatcher("gen/** linguist-generated=false")("gen/a.ts")).toBe(false);
  });

  it("applies last-match-wins semantics", () => {
    const unset = linguistGeneratedMatcher("src/** linguist-generated\nsrc/keep/** -linguist-generated");
    expect(unset("src/a.ts")).toBe(true);
    expect(unset("src/keep/a.ts")).toBe(false);

    const reset = linguistGeneratedMatcher("src/keep/** -linguist-generated\nsrc/** linguist-generated");
    expect(reset("src/keep/a.ts")).toBe(true);
  });

  it("ignores comment and blank lines", () => {
    const m = linguistGeneratedMatcher("# a comment\n\n*.min.js linguist-generated\n");
    expect(m("a.min.js")).toBe(true);
  });

  it("ignores lines that set no linguist-generated attribute", () => {
    const m = linguistGeneratedMatcher("*.ts text=auto\n*.bin binary");
    expect(m("a.ts")).toBe(false);
    expect(m("a.bin")).toBe(false);
  });

  it("agrees with gatewayIsLinguistGenerated on the fixture paths", async () => {
    const attributes = await readFixture("gateway/base/.gitattributes");
    const m = linguistGeneratedMatcher(attributes);
    const paths = [
      "pnpm-lock.yaml",
      "public/vendor.min.js",
      "src/generated/client.ts",
      "src/limiter/policy.ts",
      "src/limiter/store.ts",
      "src/middleware/auth.ts",
      "tests/rate-limit.spec.ts",
      "src/auth.ts",
    ];
    for (const path of paths) {
      expect(m(path)).toBe(gatewayIsLinguistGenerated(path));
    }
  });
});
