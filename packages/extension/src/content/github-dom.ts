import { parseEnvelope, type TransportEnvelope } from "@open-changestack/schema";

export const TAB_BAR_SELECTORS = [
  'nav[aria-label="Pull request navigation"]',
  ".tabnav-tabs",
  '[aria-label="Pull request tabs"]',
];
export const COMMENT_CONTAINER_SELECTORS = [
  ".js-comment-container",
  ".timeline-comment",
  '[data-testid="issue-comment"]',
  "article",
];
export const COMMENT_BODY_SELECTORS = [".comment-body", ".markdown-body", '[data-testid="comment-body"]'];
export const AUTHOR_SELECTORS = [
  "a.author",
  '[data-testid="author-link"]',
  'a[data-hovercard-type="user"]',
  'a[href^="/apps/"]',
];
export const PAYLOAD_PRE_SELECTORS = [
  'details pre[lang="changestack-v1"]',
  "details pre:has(> code.language-changestack-v1)",
];
export const BOT_LOGINS = ["github-actions", "github-actions[bot]"];
export const BOT_HREFS = ["/apps/github-actions"];

export function queryFirst(root: ParentNode, selectors: readonly string[]): Element | null {
  for (const selector of selectors) {
    const el = root.querySelector(selector);
    if (el) return el;
  }
  return null;
}

export function findTabBar(root: ParentNode = document): Element | null {
  return queryFirst(root, TAB_BAR_SELECTORS);
}

function hrefPath(el: Element): string | null {
  const raw = el.getAttribute("href");
  if (raw === null) return null;
  try {
    return new URL(raw, "https://github.com").pathname;
  } catch {
    return raw;
  }
}

export function isBotContainer(container: Element): boolean {
  const body = commentBody(container);
  const nested = Array.from(container.querySelectorAll(COMMENT_CONTAINER_SELECTORS.join(","))).filter(
    (c) => c !== container,
  );
  // identity comes only from GitHub's author metadata: never from inside the comment body
  // (where a forged link could live) and never from a nested comment container's author
  const isAuthorMetadata = (el: Element): boolean =>
    !(body?.contains(el) ?? false) && !nested.some((c) => c.contains(el));

  for (const selector of AUTHOR_SELECTORS) {
    for (const author of container.querySelectorAll(selector)) {
      if (!isAuthorMetadata(author)) continue;
      const text = (author.textContent ?? "").trim();
      if (BOT_LOGINS.includes(text)) return true;
      const path = hrefPath(author);
      if (path !== null && BOT_HREFS.includes(path)) return true;
    }
  }
  return false;
}

function commentBody(container: Element): Element | null {
  return queryFirst(container, COMMENT_BODY_SELECTORS);
}

export function botCommentContainers(root: ParentNode = document): Element[] {
  const containers = Array.from(root.querySelectorAll(COMMENT_CONTAINER_SELECTORS.join(",")));
  return containers.filter(isBotContainer);
}

export function findBotCommentBodies(root: ParentNode = document): Element[] {
  const bodies: Element[] = [];
  for (const container of botCommentContainers(root)) {
    const body = commentBody(container);
    if (body) bodies.push(body);
  }
  return bodies;
}

function payloadPres(body: Element): Element[] {
  const found = new Set<Element>();
  for (const selector of PAYLOAD_PRE_SELECTORS) {
    try {
      for (const el of body.querySelectorAll(selector)) found.add(el);
    } catch {
      // a selector (e.g. :has) the host engine rejects; skip it
    }
  }
  return [...found].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

export function readEnvelopeFromDom(root: ParentNode = document): TransportEnvelope | null {
  for (const container of botCommentContainers(root)) {
    const body = commentBody(container);
    if (!body) continue;
    const pres = payloadPres(body);
    const last = pres.at(-1) ?? null;
    if (!last) continue;
    const envelope = parseEnvelope(last.textContent ?? "");
    if (envelope && envelope.v === "1.0") return envelope;
  }
  return null;
}
