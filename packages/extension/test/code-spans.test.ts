import { describe, expect, it } from "vitest";
import { tokenizeCodeSpans } from "../src/shared/code-spans.ts";

describe("tokenizeCodeSpans", () => {
  it("splits a balanced single-backtick span from the surrounding text", () => {
    expect(tokenizeCodeSpans("use `foo` here")).toEqual([
      { type: "text", value: "use " },
      { type: "code", value: "foo" },
      { type: "text", value: " here" },
    ]);
  });

  it("keeps an unbalanced backtick as plain text", () => {
    expect(tokenizeCodeSpans("`unbalanced")).toEqual([{ type: "text", value: "`unbalanced" }]);
    expect(tokenizeCodeSpans("trailing`")).toEqual([{ type: "text", value: "trailing`" }]);
  });

  it("never treats an empty, double or triple backtick run as a span", () => {
    expect(tokenizeCodeSpans("a `` b")).toEqual([{ type: "text", value: "a `` b" }]);
    expect(tokenizeCodeSpans("``x``")).toEqual([{ type: "text", value: "``x``" }]);
    expect(tokenizeCodeSpans("```x```")).toEqual([{ type: "text", value: "```x```" }]);
  });

  it("rejects a span whose content exceeds 200 characters and accepts 200", () => {
    const long = "x".repeat(201);
    expect(tokenizeCodeSpans(`\`${long}\``)).toEqual([{ type: "text", value: `\`${long}\`` }]);
    const ok = "y".repeat(200);
    expect(tokenizeCodeSpans(`\`${ok}\``)).toEqual([{ type: "code", value: ok }]);
  });

  it("does not let a newline live inside a span", () => {
    expect(tokenizeCodeSpans("`a\nb`")).toEqual([{ type: "text", value: "`a\nb`" }]);
  });

  it("does not let a carriage return live inside a span", () => {
    expect(tokenizeCodeSpans("`a\rb`")).toEqual([{ type: "text", value: "`a\rb`" }]);
    expect(tokenizeCodeSpans("`a\r\nb`")).toEqual([{ type: "text", value: "`a\r\nb`" }]);
  });

  it("keeps injection payloads intact inside the code segment", () => {
    expect(tokenizeCodeSpans("x `<script>@user [a](javascript:x) ://y` z")).toEqual([
      { type: "text", value: "x " },
      { type: "code", value: "<script>@user [a](javascript:x) ://y" },
      { type: "text", value: " z" },
    ]);
  });
});
