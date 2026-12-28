import { describe, expect, it } from "vitest";
import { escapeBlock, escapeInline, escapeTableCell, tokenizeCodeSpans } from "../src/escape.ts";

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
    expect(escapeInline("a ` b")).toBe("a \\` b");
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

  it("renders a balanced span and still escapes the plain text around it", () => {
    const out = escapeBlock('propagate `"license": "MIT"` to [every] manifest');
    expect(out).toBe('propagate `"license": "MIT"` to \\[every\\] manifest');
  });

  it("escapes markup that sits outside a span while leaving span content inert", () => {
    const out = escapeBlock("call `<script>` then <b> and @user");
    expect(out).toBe("call `<script>` then &lt;b&gt; and @&#8203;user");
  });

  it("does not escape pipes inside a span but still escapes them in plain narrative text", () => {
    expect(escapeBlock("a | b `c | d`")).toBe("a \\| b `c | d`");
  });

  it("cannot open a fence from a narrative line starting with three backticks", () => {
    const out = escapeBlock("```ts\ncode\n```");
    expect(out.split("\n").every((l) => !l.startsWith("```") && !l.startsWith("~~~"))).toBe(true);
    expect(out).not.toContain("```");
  });

  it("renders a leading single-backtick span without forming a fence", () => {
    const out = escapeBlock("`rm -rf` is dangerous");
    expect(out).toBe("`rm -rf` is dangerous");
    expect(out.startsWith("```")).toBe(false);
  });
});

describe("code spans", () => {
  it("renders a balanced single-backtick span as a raw code span", () => {
    expect(escapeInline("use `foo` here")).toBe("use `foo` here");
  });

  it("keeps span content raw so entities, mentions, links and schemes stay inert", () => {
    expect(escapeInline("`<script>@user [x](javascript:alert) ://evil`")).toBe(
      "`<script>@user [x](javascript:alert) ://evil`",
    );
    expect(escapeInline("before `a` [after](x) @y")).toBe("before `a` \\[after\\](x) @&#8203;y");
  });

  it("escapes an unbalanced backtick", () => {
    expect(escapeInline("`unbalanced")).toBe("\\`unbalanced");
    expect(escapeInline("trailing`")).toBe("trailing\\`");
  });

  it("does not treat an empty span as a span", () => {
    expect(escapeInline("a `` b")).toBe("a \\`\\` b");
  });

  it("never treats a double or triple backtick run as a delimiter", () => {
    expect(escapeInline("``x``")).toBe("\\`\\`x\\`\\`");
    expect(escapeInline("```x```")).toBe("\\`\\`\\`x\\`\\`\\`");
  });

  it("rejects a span longer than 200 content characters", () => {
    const long = "x".repeat(201);
    expect(escapeInline(`\`${long}\``)).toBe(`\\\`${long}\\\``);
    const ok = "y".repeat(200);
    expect(escapeInline(`\`${ok}\``)).toBe(`\`${ok}\``);
  });

  it("does not let a newline live inside a span", () => {
    const out = escapeBlock("`a\nb`");
    expect(out).toBe("\\`a\nb\\`");
  });

  it("escapes a pipe inside a span only for table cells", () => {
    expect(escapeTableCell("col `a | b` end")).toBe("col `a \\| b` end");
    expect(escapeTableCell("plain | pipe")).toBe("plain \\| pipe");
  });

  it("collapses a tab inside a span to a space in every escaper", () => {
    expect(escapeInline("`a\tb`")).toBe("`a b`");
    expect(escapeTableCell("`a\t|b`")).toBe("`a \\|b`");
    expect(escapeBlock("see `a\tb` here")).toBe("see `a b` here");
    for (const out of [escapeInline("`a\tb`"), escapeTableCell("`a\t|b`"), escapeBlock("x `a\tb`")]) {
      expect(out).not.toContain("\t");
    }
  });

  it("tokenizes text and code segments", () => {
    expect(tokenizeCodeSpans("a `b` c")).toEqual([
      { type: "text", value: "a " },
      { type: "code", value: "b" },
      { type: "text", value: " c" },
    ]);
    expect(tokenizeCodeSpans("``x``")).toEqual([{ type: "text", value: "``x``" }]);
  });
});

describe("line endings never escape a span", () => {
  const noLineEnd = (s: string): void => {
    expect(s).not.toContain("\r");
    expect(s).not.toContain("\n");
  };
  const noOpenerLine = (s: string): void => {
    for (const line of s.split(/\r\n|\r|\n/)) {
      expect(line.startsWith("```")).toBe(false);
      expect(line.startsWith("~~~")).toBe(false);
      expect(line.startsWith("<")).toBe(false);
    }
  };

  const CASES = ["`a\r~~~changestack-v1`", "`a\r```x`", "`x\r<div>@user [x](https://e.vil)</div>`", "`a\r\nb`"];

  for (const input of CASES) {
    it(`keeps a carriage return from opening a block in ${JSON.stringify(input)}`, () => {
      const inline = escapeInline(input);
      const cell = escapeTableCell(input);
      noLineEnd(inline);
      noLineEnd(cell);
      noOpenerLine(inline);
      noOpenerLine(cell);
      noOpenerLine(escapeBlock(input));
    });
  }

  it("still renders a span once the carriage return is gone", () => {
    expect(escapeInline("`a~~~b`")).toBe("`a~~~b`");
  });
});
