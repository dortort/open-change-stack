// Manual, network-only snapshot refresh (never in CI); writes SNAPSHOTS.md describing the output: node .../refresh-snapshots.mjs [pr-url]
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { buildInlineEnvelope, encodeArtifact, serializeEnvelope } from "../../../schema/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..");
const prUrl = process.argv[2] ?? "https://github.com/dortort/open-change-stack/pull/7";
const UA = "Mozilla/5.0 (X11; Linux x86_64) open-change-stack-snapshot";
const STICKY_MARKER = "open-changestack:sticky-v1";

async function fetchText(url, headers = {}) {
  const res = await fetch(url, { headers: { "User-Agent": UA, ...headers } });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.text();
}

function strip(dom) {
  const { document } = dom.window;
  for (const el of document.querySelectorAll("script, link, style, template, noscript, meta")) {
    if (el.tagName === "META" && el.getAttribute("charset")) continue;
    el.remove();
  }
  for (const img of document.querySelectorAll("img, source, picture, video, audio, iframe, object, embed")) {
    img.remove();
  }
  for (const el of document.querySelectorAll("[style]")) {
    const s = el.getAttribute("style") ?? "";
    if (/url\(/i.test(s)) el.setAttribute("style", s.replace(/url\([^)]*\)/gi, "none"));
  }
  for (const use of document.querySelectorAll("use")) {
    const href = use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "";
    if (/^https?:/i.test(href)) use.remove();
  }
  for (const input of document.querySelectorAll('input[name="authenticity_token"], input[type="hidden"]')) {
    if (input.getAttribute("value")) input.setAttribute("value", "");
  }
  // the raw comment markdown is mirrored into "copy markdown" controls; drop it so no stale payload survives
  for (const el of document.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (attr.value.includes(STICKY_MARKER)) el.setAttribute(attr.name, "");
    }
  }
  const isTracking = (name) =>
    /^data-(hydro|octo|ga|analytics)/.test(name) || name.endsWith("-hmac") || name === "data-csrf-token";
  for (const el of document.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (isTracking(attr.name)) el.removeAttribute(attr.name);
      else if (attr.name === "data-nonce" || attr.name.endsWith("-nonce")) el.setAttribute(attr.name, "");
    }
  }
}

async function main() {
  // The e2e injects the sample artifact at test time, but the committed fixture also carries an
  // inline envelope so routes that serve the page verbatim decode the same artifact as pr-page.diff.
  const artifact = JSON.parse(
    await readFile(join(repoRoot, "packages/test-support/fixtures/sample.artifact.json"), "utf8"),
  );
  const enc = await encodeArtifact(artifact);
  const envelope = serializeEnvelope(buildInlineEnvelope(artifact.snapshot.head_sha, enc.data));

  const prHtml = await fetchText(prUrl);
  const prDom = new JSDOM(prHtml);
  const { document } = prDom.window;
  const pre = document.querySelector('details pre[lang="changestack-v1"]');
  if (!pre) throw new Error(`no changestack-v1 payload found on ${prUrl}; the bot comment must exist`);
  const code = pre.querySelector("code") ?? pre;
  code.textContent = envelope;
  // GitHub mirrors the payload into a clipboard-copy attribute on an ancestor; keep it in sync
  const clip = pre.closest("[data-snippet-clipboard-copy-content]");
  if (clip) clip.setAttribute("data-snippet-clipboard-copy-content", envelope);
  strip(prDom);
  await writeFile(join(here, "pr-page.html"), prDom.serialize());

  const repoUrl = prUrl.replace(/\/pull\/\d+.*$/, "");
  const repoHtml = await fetchText(repoUrl);
  const repoDom = new JSDOM(repoHtml);
  // the rendered README is irrelevant to the soft-navigation mount test and must not reproduce prose from it
  for (const readme of repoDom.window.document.querySelectorAll("#readme, article.markdown-body")) readme.remove();
  strip(repoDom);
  await writeFile(join(here, "repo-home.html"), repoDom.serialize());

  const diff = await readFile(join(repoRoot, "packages/test-support/fixtures/gateway.diff"), "utf8");
  await writeFile(join(here, "pr-page.diff"), diff);

  const today = new Date().toISOString().slice(0, 10);
  await writeFile(
    join(here, "SNAPSHOTS.md"),
    `# GitHub page snapshots\n\nCaptured ${today} from ${prUrl} and its repository home, logged out, with\nrefresh-snapshots.mjs. Scripts, external stylesheets, images and tracking are stripped.\n\n- pr-page.html — real GitHub PR chrome with a **real** \`github-actions[bot]\` sticky comment,\n  captured from a live Action run on this repository. Only the payload inside the comment's\n  \`changestack-v1\` block is swapped for the gateway sample artifact's inline envelope so it\n  matches pr-page.diff; the bot comment's container, author metadata and walkthrough markup are\n  GitHub's own. The e2e replaces the payload again at test time via \`pageWithArtifact\`. The raw\n  markdown mirrored into the comment's copy controls is stripped.\n- pr-page.diff — the committed \`gateway.diff\` fixture; the e2e routes \`api.github.com\`'s\n  REST diff for \`acme/gateway#42\` to this file so it matches the artifact in the payload.\n- repo-home.html — real GitHub repository home, used for the soft-navigation mount test.\n\nSelectors in src/content/github-dom.ts are validated against these files by\ntest/github-dom.test.ts and e2e/mount.spec.ts; a GitHub markup change fails those after a refresh.\n`,
  );
  console.log("wrote pr-page.html, repo-home.html, pr-page.diff, SNAPSHOTS.md");
}

await main();
