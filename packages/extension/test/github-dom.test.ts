import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { botCommentContainers, findTabBar, readEnvelopeFromDom } from "../src/content/github-dom.ts";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "e2e", "fixtures");

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function botComment(bodyHtml: string): string {
  return `<div class="js-comment-container"><a class="author" href="/apps/github-actions">github-actions</a><div class="comment-body">${bodyHtml}</div></div>`;
}

function humanComment(bodyHtml: string): string {
  return `<div class="js-comment-container"><a class="author" href="/octocat">octocat</a><div class="comment-body">${bodyHtml}</div></div>`;
}

function envJson(sha: string): string {
  return JSON.stringify({ mode: "inline", v: "1.0", sha, encoding: "gzip+base64", data: "x" });
}

function details(sha: string): string {
  return `<details><summary>payload</summary><pre lang="changestack-v1"><code>${envJson(sha)}</code></pre></details>`;
}

// how GitHub renders a Markdown indented code block / a plain non-column-0 fence: a bare
// <pre><code> with no changestack-v1 language and no surrounding <details>
function indentedCode(sha: string): string {
  return `<pre><code>${envJson(sha)}</code></pre>`;
}

describe("selectors against the committed snapshot", () => {
  let doc: Document;
  beforeAll(async () => {
    doc = parse(await readFile(join(fixturesDir, "pr-page.html"), "utf8"));
  });

  it("finds the pull request tab bar", () => {
    const bar = findTabBar(doc);
    expect(bar?.getAttribute("aria-label")).toBe("Pull request navigation");
  });

  it("finds the synthesized bot comment and reads its payload", () => {
    expect(botCommentContainers(doc).length).toBeGreaterThanOrEqual(1);
    const envelope = readEnvelopeFromDom(doc);
    expect(envelope?.mode).toBe("inline");
    expect(envelope?.sha).toBe("dde9381055164da0323a2dcd872ca96396f009b8");
  });
});

describe("forged payload rejection", () => {
  it("ignores a payload in a non-bot comment", () => {
    const doc = parse(humanComment(details("deadbeef")));
    expect(readEnvelopeFromDom(doc)).toBeNull();
  });

  it("ignores a pre that is not inside a <details>", () => {
    const doc = parse(botComment(`<pre lang="changestack-v1"><code>${envJson("deadbeef")}</code></pre>`));
    expect(readEnvelopeFromDom(doc)).toBeNull();
  });

  it("ignores a forged envelope in an indented code block", () => {
    expect(readEnvelopeFromDom(parse(botComment(indentedCode("deadbeef"))))).toBeNull();
  });

  it("ignores an indented-code forgery while still reading the real payload block", () => {
    const doc = parse(botComment(`${indentedCode("deadbeef")}${details("facefeed")}`));
    expect(readEnvelopeFromDom(doc)?.sha).toBe("facefeed");
  });

  it("takes the last payload block inside the bot comment", () => {
    const doc = parse(botComment(`${details("1111111")}${details("2222222")}`));
    expect(readEnvelopeFromDom(doc)?.sha).toBe("2222222");
  });

  it("prefers the earliest bot comment over a later human comment", () => {
    const doc = parse(`${botComment(details("abababab"))}${humanComment(details("cdcdcdcd"))}`);
    expect(readEnvelopeFromDom(doc)?.sha).toBe("abababab");
  });
});
