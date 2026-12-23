import { describe, expect, it } from "vitest";
import { escapeBlock, escapeInline, escapeTableCell } from "../src/escape.ts";

describe("escapeInline", () => {
  it("escapes backslash first so later inserts are not double-escaped", () => {
    expect(escapeInline("\\")).toBe("\\\\");
    expect(escapeInline("[")).toBe("\\[");
    expect(escapeInline("\\[")).toBe("\\\\\\[");
  });

  it("applies every rule in order", () => {
    expect(escapeInline("&")).toBe("&amp;");
    expect(escapeInline("<")).toBe("&lt;");
    expect(escapeInline(">")).toBe("&gt;");
    expect(escapeInline("@user")).toBe("@&#8203;user");
    expect(escapeInline("`code`")).toBe("\\`code\\`");
    expect(escapeInline("]")).toBe("\\]");
    expect(escapeInline("!")).toBe("\\!");
    expect(escapeInline("*")).toBe("\\*");
    expect(escapeInline("_")).toBe("\\_");
    expect(escapeInline("~")).toBe("\\~");
  });

  it("breaks autolinks by inserting a zero-width space after the scheme", () => {
    expect(escapeInline("https://example.com")).toBe("https:/&#8203;/example.com");
  });

  it("keeps the ampersand entity intact for @ and :// rules (ampersand escaped earlier)", () => {
    expect(escapeInline("a@b://c")).toBe("a@&#8203;b:/&#8203;/c");
  });

  it("collapses newlines, carriage returns and tabs to single spaces", () => {
    expect(escapeInline("a\nb\tc")).toBe("a b c");
    expect(escapeInline("a\r\nb\rc")).toBe("a  b c");
  });
});

describe("escapeTableCell", () => {
  it("escapes pipes in addition to inline rules", () => {
    expect(escapeTableCell("a|b")).toBe("a\\|b");
    expect(escapeTableCell("<a>|c")).toBe("&lt;a&gt;\\|c");
  });
});

describe("escapeBlock", () => {
  it("strips leading indentation so no indented code block can form", () => {
    const out = escapeBlock("    const secret = 1;");
    expect(out.startsWith(" ")).toBe(false);
    expect(out).not.toMatch(/^ {4}/);
  });

  it("escapes a tab-indented line too", () => {
    const out = escapeBlock("\t\tvalue");
    expect(out).toBe("value");
  });

  it("prefixes a backslash to leading block markers", () => {
    expect(escapeBlock("# heading")).toBe("\\# heading");
    expect(escapeBlock("- item")).toBe("\\- item");
    expect(escapeBlock("+ item")).toBe("\\+ item");
    expect(escapeBlock("= underline")).toBe("\\= underline");
    expect(escapeBlock("1. ordered")).toBe("\\1. ordered");
    expect(escapeBlock("2) ordered")).toBe("\\2) ordered");
  });

  it("collapses three or more newlines to two", () => {
    expect(escapeBlock("a\n\n\n\nb")).toBe("a\n\nb");
  });

  it("escapes pipes per line", () => {
    expect(escapeBlock("a | b")).toBe("a \\| b");
  });

  it("normalises CRLF and lone CR before splitting into lines", () => {
    expect(escapeBlock("line1\r\nline2\rline3")).toBe("line1\nline2\nline3");
  });

  it("neutralises a fenced code block smuggled in the narrative", () => {
    const out = escapeBlock("```changestack-v1\nmalicious\n```");
    expect(out).not.toContain("```");
    expect(out).toContain("\\`\\`\\`");
  });
});
