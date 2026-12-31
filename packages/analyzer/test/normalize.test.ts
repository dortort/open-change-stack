import { describe, expect, test } from "vitest";
import { truncateKeepingMarker } from "../src/verifier/humanize.ts";
import { truncateToLimit } from "../src/verifier/normalize.ts";

describe("truncateToLimit word-aware", () => {
  test("text that fits is kept verbatim", () => {
    const r = truncateToLimit("short enough", 50);
    expect(r).toEqual({ value: "short enough", truncated: false });
  });

  test("prefers the last sentence end at or before the limit", () => {
    const r = truncateToLimit("The quick brown fox jumped. More text here that overflows the limit.", 40);
    expect(r.value).toBe("The quick brown fox jumped.…");
    expect(r.truncated).toBe(true);
    expect(r.value.length).toBeLessThanOrEqual(40);
  });

  test("a sentence end that keeps under 60% is rejected in favour of a whitespace boundary", () => {
    const r = truncateToLimit("Ok. now continue with several more words here please", 30);
    expect(r.value).toBe("Ok. now continue with several…");
    expect(r.value.length).toBeLessThanOrEqual(30);
  });

  test("falls back to the last whitespace boundary when no sentence end fits", () => {
    const r = truncateToLimit("one two three four five six seven eight nine ten eleven", 20);
    expect(r.value).toBe("one two three four…");
    expect(r.value.length).toBeLessThanOrEqual(20);
  });

  test("hard-cuts a single long word when no boundary exists in the last 40%", () => {
    const r = truncateToLimit("x".repeat(50), 10);
    expect(r.value).toBe(`${"x".repeat(9)}…`);
    expect(r.value.length).toBe(10);
  });

  test("never splits a code span: drops it at a whitespace boundary", () => {
    const r = truncateToLimit("alpha beta `gammaspan` end", 15);
    expect(r.value).toBe("alpha beta…");
    expect(r.value).not.toContain("`");
  });

  test("never splits a code span: backs out of it on the hard-cut path", () => {
    const r = truncateToLimit("ab`codespanxyz`cd", 8);
    expect(r.value).toBe("ab…");
    expect(r.value).not.toContain("codespan");
    expect(r.value).not.toContain("`");
  });

  test("never splits a protected label range", () => {
    const value = "intro words src/app.ts lines 10-24 trailing";
    const label: [number, number] = [12, 34];
    expect(value.slice(label[0], label[1])).toBe("src/app.ts lines 10-24");
    const r = truncateToLimit(value, 25, [label]);
    expect(r.value).toBe("intro words…");
    expect(r.value).not.toContain("src/app");
  });

  test("never exceeds the limit across many inputs", () => {
    const samples = [
      "A sentence. Another sentence that keeps going until it is cut.",
      "no-spaces-here-at-all-just-one-really-long-token-value-xxxxxxxxxx",
      "mixed `code span` and words and more words and even more words here",
      "ends with period exactly at the boundary. tail tail tail tail tail",
    ];
    for (const s of samples) {
      for (const max of [8, 12, 20, 32, 48]) {
        const r = truncateToLimit(s, max);
        expect(r.value.length).toBeLessThanOrEqual(max);
        if (s.length > max) expect(r.value.endsWith("…")).toBe(true);
      }
    }
  });
});

describe("truncateKeepingMarker word-aware", () => {
  test("keeps the quoted-code marker and stays within the limit", () => {
    const text = "alpha beta gamma delta epsilon zeta eta [quoted code removed]";
    const out = truncateKeepingMarker(text, 36);
    expect(out.endsWith("[quoted code removed]")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(36);
    expect(out).toContain("…");
  });

  test("returns text unchanged when it already fits", () => {
    const text = "short [quoted code removed]";
    expect(truncateKeepingMarker(text, 200)).toBe(text);
  });
});
