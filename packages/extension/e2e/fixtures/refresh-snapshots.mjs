// Manual snapshot refresh. Needs network; NEVER run in CI.
// Usage: node packages/extension/e2e/fixtures/refresh-snapshots.mjs [pr-url]
// Fetches a public GitHub PR page and repo home (logged out), strips scripts,
// external stylesheets, images and tracking, synthesizes a github-actions[bot]
// sticky comment for the gateway fixture (body rendered through GitHub's POST
// /markdown API), and writes pr-page.html, pr-page.diff, repo-home.html.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { buildInlineEnvelope, encodeArtifact, renderPayloadBlock } from "../../../schema/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..");
const prUrl = process.argv[2] ?? "https://github.com/dortort/open-change-stack/pull/1";
const UA = "Mozilla/5.0 (X11; Linux x86_64) open-change-stack-snapshot";

async function fetchText(url, headers = {}) {
  const res = await fetch(url, { headers: { "User-Agent": UA, ...headers } });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.text();
}

function riskCounts(layers) {
  const c = { high: 0, medium: 0, low: 0 };
  for (const l of layers) c[l.risk]++;
  return c;
}

function renderSticky(artifact, payloadBlock) {
  const { overview, snapshot, layers, findings } = artifact;
  const sev = (s) => findings.filter((f) => f.severity === s).length;
  const rc = riskCounts(layers);
  const sha7 = snapshot.head_sha.slice(0, 7);
  const rows = layers
    .map((l) => {
      const risk = l.id === "layer-generated" ? "not analyzed" : l.risk;
      return `| ${l.order} | ${l.title} | ${risk} | ${l.hunks.length} |`;
    })
    .join("\n");
  const withDiagram = layers.find((l) => l.diagram);
  const diagram = withDiagram
    ? `#### Diagram: ${withDiagram.order}. ${withDiagram.title}: ${withDiagram.diagram.title}\n\`\`\`mermaid\n${withDiagram.diagram.mermaid}\n\`\`\`\n`
    : "";
  const list = (items, join) => (items.length > 0 ? items.join(join) : "none");
  return [
    "<!-- open-changestack:sticky-v1 -->",
    `## Change Stack: ${overview.headline}`,
    "",
    `**Overall risk:** ${overview.risk_level} · **Findings:** ${sev("critical")} critical · ${sev("major")} major · ${sev("minor")} minor · **Layers:** ${rc.high} high · ${rc.medium} medium · ${rc.low} low · **Snapshot:** \`${sha7}\``,
    "",
    `[Review Change Stack →](https://github.com/${snapshot.repo}/pull/${snapshot.pr_number}#changestack/overview?sha=${snapshot.head_sha})`,
    "",
    overview.narrative,
    "",
    "| Order | Layer | Risk | Hunks |",
    "|---|---|---|---|",
    rows,
    "",
    "**Blast radius**",
    `- Affected modules: ${list(overview.blast_radius.affected_modules, ", ")}`,
    `- Upstream callers: ${list(overview.blast_radius.upstream_callers, ", ")}`,
    `- Breaking risks: ${list(overview.blast_radius.breaking_risks, "; ")}`,
    "",
    diagram,
    "_Install the Open Change Stack browser extension to review this pull request layer by layer._",
    "",
    payloadBlock,
    "",
  ].join("\n");
}

async function renderMarkdown(text) {
  const res = await fetch("https://api.github.com/markdown", {
    method: "POST",
    headers: { Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ text, mode: "gfm" }),
  });
  if (!res.ok) throw new Error(`POST /markdown -> ${res.status}`);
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
  const isTracking = (name) =>
    /^data-(hydro|octo|ga|analytics)/.test(name) || name.endsWith("-hmac") || name === "data-csrf-token";
  for (const el of document.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (isTracking(attr.name)) el.removeAttribute(attr.name);
      else if (attr.name === "data-nonce" || attr.name.endsWith("-nonce")) el.setAttribute(attr.name, "");
    }
  }
}

function synthesizeBotComment(document, renderedHtml) {
  const container = document.querySelector(".js-comment-container, .timeline-comment");
  if (!container) throw new Error("no comment container to clone");
  const clone = container.cloneNode(true);
  for (const a of clone.querySelectorAll('a.author, a[data-hovercard-type="user"]')) {
    a.setAttribute("href", "/apps/github-actions");
    a.setAttribute("class", "author");
    a.removeAttribute("data-hovercard-type");
    a.textContent = "github-actions";
  }
  const body = clone.querySelector(".comment-body, .markdown-body");
  if (!body) throw new Error("no comment body in clone");
  body.innerHTML = renderedHtml;
  if (!body.classList.contains("comment-body")) body.classList.add("comment-body");
  container.parentNode.insertBefore(clone, container.nextSibling);
}

async function main() {
  const artifact = JSON.parse(await readFile(join(repoRoot, "packages/test-support/fixtures/sample.artifact.json"), "utf8"));
  const enc = await encodeArtifact(artifact);
  const envelope = buildInlineEnvelope(artifact.snapshot.head_sha, enc.data);
  const payloadBlock = renderPayloadBlock(envelope, enc.gzipBytes);
  const stickyMarkdown = renderSticky(artifact, payloadBlock);
  const renderedHtml = await renderMarkdown(stickyMarkdown);

  const prHtml = await fetchText(prUrl);
  const prDom = new JSDOM(prHtml);
  synthesizeBotComment(prDom.window.document, renderedHtml);
  strip(prDom);
  await writeFile(join(here, "pr-page.html"), prDom.serialize());

  const repoUrl = prUrl.replace(/\/pull\/\d+.*$/, "");
  const repoHtml = await fetchText(repoUrl);
  const repoDom = new JSDOM(repoHtml);
  strip(repoDom);
  await writeFile(join(here, "repo-home.html"), repoDom.serialize());

  const diff = await readFile(join(repoRoot, "packages/test-support/fixtures/gateway.diff"), "utf8");
  await writeFile(join(here, "pr-page.diff"), diff);

  const today = new Date().toISOString().slice(0, 10);
  await writeFile(
    join(here, "SNAPSHOTS.md"),
    `# GitHub page snapshots\n\nCaptured ${today} from ${prUrl} and its repository home, logged out, with\nrefresh-snapshots.mjs. Scripts, external stylesheets, images and tracking are stripped.\n\n- pr-page.html — real GitHub PR chrome. The sticky \`github-actions[bot]\` comment is\n  **synthesized**: PR #1 has no bot comment, so its body is the gateway fixture's sticky\n  walkthrough rendered through GitHub's \`POST /markdown\` API and placed in a clone of the\n  real description comment with the author set to \`github-actions[bot]\`. Replace it with a\n  real bot comment once the action has run on this repository.\n- pr-page.diff — the committed \`gateway.diff\` fixture; the e2e routes \`api.github.com\`'s\n  REST diff for \`acme/gateway#42\` to this file so it matches the artifact in the payload.\n- repo-home.html — real GitHub repository home, used for the soft-navigation mount test.\n\nSelectors in src/content/github-dom.ts are validated against these files by\ntest/github-dom.test.ts and e2e/mount.spec.ts; a GitHub markup change fails those after a refresh.\n`,
  );
  console.log("wrote pr-page.html, repo-home.html, pr-page.diff, SNAPSHOTS.md");
}

await main();
