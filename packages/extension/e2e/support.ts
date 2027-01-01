import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildInlineEnvelope,
  buildRefPointerEnvelope,
  type ChangeStackArtifactV1,
  encodeArtifact,
  serializeEnvelope,
} from "@open-changestack/schema";
import { type BrowserContext, test as base, chromium, type Worker } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));
export const DIST = join(here, "..", "dist");
export const FIXTURES = join(here, "fixtures");

export const OWNER = "acme";
export const REPO = "gateway";
export const PR_NUMBER = 42;
export const HEAD_SHA = "dde9381055164da0323a2dcd872ca96396f009b8";
export const BASE_SHA = "e2f790679693cb6039c395f5bd1ccd994900416e";
export const PR_URL = `https://github.com/${OWNER}/${REPO}/pull/${PR_NUMBER}`;
export const PR_NODE_ID = "PR_kwDOtest42";

export function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

const TEST_SUPPORT_FIXTURES = join(here, "..", "..", "test-support", "fixtures");

export function sampleArtifact(): ChangeStackArtifactV1 {
  return JSON.parse(readFileSync(join(TEST_SUPPORT_FIXTURES, "sample.artifact.json"), "utf8")) as ChangeStackArtifactV1;
}

export function testSupportArtifact(name: string): ChangeStackArtifactV1 {
  return JSON.parse(readFileSync(join(TEST_SUPPORT_FIXTURES, name), "utf8")) as ChangeStackArtifactV1;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function pageWithEnvelope(envelope: string): string {
  const base = fixture("pr-page.html");
  return base.replace(
    /(<pre lang="changestack-v1"[^>]*><code[^>]*>)[\s\S]*?(<\/code><\/pre>)/,
    `$1${escapeHtml(envelope)}$2`,
  );
}

export async function pageWithArtifact(artifact: ChangeStackArtifactV1): Promise<string> {
  const enc = await encodeArtifact(artifact);
  return pageWithEnvelope(serializeEnvelope(buildInlineEnvelope(artifact.snapshot.head_sha, enc.data)));
}

export function pageWithRefEnvelope(artifact: ChangeStackArtifactV1, blobSha: string): string {
  const envelope = serializeEnvelope(
    buildRefPointerEnvelope(artifact.snapshot.head_sha, "refs/changestack/pr-42", blobSha, 1000),
  );
  return pageWithEnvelope(envelope);
}

export interface BlockedRequest {
  url: string;
  fromServiceWorker: boolean;
}

export const test = base.extend<{
  context: BrowserContext;
  serviceWorker: Worker;
  extensionId: string;
  blockedRequests: BlockedRequest[];
}>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixtures require object destructuring
  blockedRequests: async ({}, use) => {
    await use([]);
  },
  context: async ({ headless, blockedRequests }, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless,
      args: [
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        "--no-first-run",
        "--no-default-browser-check",
      ],
    });
    // lowest-priority fail-closed guard: aborts every http(s) request no later route handles
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = request.url();
      if (/^https?:/i.test(url)) {
        blockedRequests.push({ url, fromServiceWorker: request.serviceWorker() !== null });
        await route.abort("blockedbyclient");
        return;
      }
      await route.fallback();
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://github.com" });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker");
    await use(worker);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },
});

export const expect = test.expect;

export interface ReviewThreadSeed {
  id: string;
  isResolved?: boolean;
  isOutdated?: boolean;
  path: string;
  line: number | null;
  startLine?: number | null;
  diffSide?: "LEFT" | "RIGHT";
  comments?: Array<{ id: string; body: string; author: string; createdAt: string; url: string }>;
}

export interface GitHubRouteOptions {
  headSha?: string | (() => string);
  diffStatus?: number;
  threads?: ReviewThreadSeed[];
  recordHosts?: Set<string>;
  onGraphql?: (operation: string, variables: Record<string, unknown>, token: string | null) => void;
  submitResult?: { id: string; state: string; url: string; submittedAt: string | null };
  prPageHtml?: string;
  blobContent?: string;
  blobFailuresBeforeSuccess?: number;
  contentsStatus?: number;
  onContents?: (path: string, ref: string) => void;
}

function json(body: unknown, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

export async function routeGitHub(context: BrowserContext, opts: GitHubRouteOptions = {}): Promise<void> {
  const headShaFor = (): string => (typeof opts.headSha === "function" ? opts.headSha() : (opts.headSha ?? HEAD_SHA));
  let blobCalls = 0;
  const prPageHtml = opts.prPageHtml ?? fixture("pr-page.html");
  const repoHtml = fixture("repo-home.html");
  const diff = fixture("pr-page.diff");

  await context.route(`https://github.com/${OWNER}/${REPO}`, async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: repoHtml });
  });

  await context.route(`https://github.com/${OWNER}/${REPO}/pull/${PR_NUMBER}*`, async (route) => {
    if (route.request().resourceType() !== "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: prPageHtml });
      return;
    }
    await route.fulfill({ status: 200, contentType: "text/html", body: prPageHtml });
  });

  await context.route("https://github.com/login/device/code", async (route) => {
    await route.fulfill(
      json({
        device_code: "device-code-xyz",
        user_code: "WDJB-MJHT",
        verification_uri: "https://github.com/login/device",
        expires_in: 900,
        interval: 1,
      }),
    );
  });

  await context.route("https://github.com/login/oauth/access_token", async (route) => {
    await route.fulfill(json({ access_token: "gho_test_token", token_type: "bearer", scope: "repo,read:user" }));
  });

  await context.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const accept = req.headers().accept ?? "";
    const auth = req.headers().authorization ?? null;
    const token = auth ? auth.replace(/^Bearer\s+/i, "") : null;

    if (path === "/user") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "x-oauth-scopes": "repo, read:user" },
        body: JSON.stringify({ login: "octocat", avatar_url: "https://example.invalid/a.png" }),
      });
      return;
    }

    if (path === `/repos/${OWNER}/${REPO}/pulls/${PR_NUMBER}`) {
      if (accept.includes("diff")) {
        if (opts.diffStatus && opts.diffStatus !== 200) {
          await route.fulfill({ status: opts.diffStatus, contentType: "application/json", body: "{}" });
          return;
        }
        await route.fulfill({ status: 200, contentType: "text/plain", body: diff });
        return;
      }
      await route.fulfill(
        json({ number: PR_NUMBER, head: { sha: headShaFor() }, base: { sha: BASE_SHA }, node_id: PR_NODE_ID }),
      );
      return;
    }

    if (path === "/graphql") {
      const payload = JSON.parse(req.postData() ?? "{}") as { query: string; variables: Record<string, unknown> };
      const query = payload.query;
      if (query.includes("PullRequestState")) {
        opts.onGraphql?.("PullRequestState", payload.variables, token);
        await route.fulfill(
          json({
            data: {
              repository: {
                pullRequest: {
                  id: PR_NODE_ID,
                  headRefOid: headShaFor(),
                  reviewThreads: {
                    pageInfo: { hasNextPage: false, endCursor: null },
                    nodes: (opts.threads ?? []).map((t) => ({
                      id: t.id,
                      isResolved: t.isResolved ?? false,
                      isOutdated: t.isOutdated ?? false,
                      path: t.path,
                      line: t.line,
                      startLine: t.startLine ?? null,
                      diffSide: t.diffSide ?? "RIGHT",
                      startDiffSide: null,
                      comments: {
                        nodes: t.comments ?? [
                          {
                            id: `${t.id}-c`,
                            body: "existing",
                            createdAt: "2026-01-01T00:00:00Z",
                            url: "https://github.com/x",
                            author: { login: "octocat" },
                          },
                        ],
                      },
                    })),
                  },
                },
              },
            },
          }),
        );
        return;
      }
      if (query.includes("SubmitChangeStackReview")) {
        opts.onGraphql?.("SubmitChangeStackReview", payload.variables, token);
        const result = opts.submitResult ?? {
          id: "PRR_test",
          state: "COMMENTED",
          url: "https://github.com/x#review",
          submittedAt: "2026-02-01T00:00:00Z",
        };
        await route.fulfill(json({ data: { addPullRequestReview: { pullRequestReview: result } } }));
        return;
      }
      if (query.includes("ReplyToReviewThread")) {
        opts.onGraphql?.("ReplyToReviewThread", payload.variables, token);
        await route.fulfill(
          json({
            data: {
              addPullRequestReviewThreadReply: { comment: { id: "RC_reply1", url: "https://github.com/reply1" } },
            },
          }),
        );
        return;
      }
      if (query.includes("ResolveReviewThread")) {
        opts.onGraphql?.("ResolveReviewThread", payload.variables, token);
        await route.fulfill(
          json({ data: { resolveReviewThread: { thread: { id: payload.variables.threadId, isResolved: true } } } }),
        );
        return;
      }
      if (query.includes("UnresolveReviewThread")) {
        opts.onGraphql?.("UnresolveReviewThread", payload.variables, token);
        await route.fulfill(
          json({ data: { unresolveReviewThread: { thread: { id: payload.variables.threadId, isResolved: false } } } }),
        );
        return;
      }
      await route.fulfill(json({ data: {} }));
      return;
    }

    if (path.startsWith(`/repos/${OWNER}/${REPO}/git/blobs/`)) {
      blobCalls++;
      if (opts.blobFailuresBeforeSuccess && blobCalls <= opts.blobFailuresBeforeSuccess) {
        await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
        return;
      }
      await route.fulfill(json({ content: opts.blobContent ?? "", encoding: "base64" }));
      return;
    }

    if (path.startsWith(`/repos/${OWNER}/${REPO}/issues/${PR_NUMBER}/comments`)) {
      await route.fulfill(json([]));
      return;
    }

    const contentsPrefix = `/repos/${OWNER}/${REPO}/contents/`;
    if (path.startsWith(contentsPrefix)) {
      const ref = url.searchParams.get("ref") ?? "";
      const decoded = path
        .slice(contentsPrefix.length)
        .split("/")
        .map((s) => decodeURIComponent(s))
        .join("/");
      opts.onContents?.(decoded, ref);
      if (opts.contentsStatus && opts.contentsStatus !== 200) {
        await route.fulfill({ status: opts.contentsStatus, contentType: "application/json", body: "{}" });
        return;
      }
      if (ref !== headShaFor()) {
        await route.fulfill(json({}, 404));
        return;
      }
      let body: string | null = null;
      try {
        body = readFileSync(join(TEST_SUPPORT_FIXTURES, "gateway", "head", decoded), "utf8");
      } catch {
        body = null;
      }
      if (body === null) {
        await route.fulfill(json({}, 404));
        return;
      }
      await route.fulfill({ status: 200, contentType: "text/plain", body });
      return;
    }

    await route.fulfill(json({}, 404));
  });

  if (opts.recordHosts) {
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === "https:" || url.protocol === "http:") opts.recordHosts?.add(url.host);
      await route.fallback();
    });
  }
}

export async function openWorkspace(page: import("@playwright/test").Page): Promise<void> {
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
}

// Open the header sign-in popover and start the Device Flow.
export async function startDeviceFlow(page: import("@playwright/test").Page): Promise<void> {
  await page.locator('[data-testid="ocs-signin-open"]').click();
  await page.getByText("Sign in with GitHub").click();
}

type Page = import("@playwright/test").Page;

// The I4 DOM comparison (contract 6.4) excludes exactly the two nodes the extension adds.
export async function nativeDom(page: Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    for (const el of clone.querySelectorAll("[data-ocs-tab], #ocs-root")) el.remove();
    return clone.innerHTML;
  });
}

// The href of the native Pull request navigation tab that GitHub marks selected.
export async function selectedNativeTabHref(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Pull request navigation"]');
    const tab = Array.from(nav?.querySelectorAll<HTMLAnchorElement>("a") ?? [])
      .filter((a) => !a.hasAttribute("data-ocs-tab"))
      .find((a) => {
        const current = a.getAttribute("aria-current");
        if (current !== null && current !== "false") return true;
        return a.getAttribute("aria-selected") === "true";
      });
    return tab?.getAttribute("href") ?? null;
  });
}

// AA69: while the workspace is open the comparison additionally ignores the three
// selection attributes on the one native tab that was selected when it opened.
export async function nativeDomIgnoringHandoff(page: Page, handoffHref: string): Promise<string> {
  return page.evaluate((href) => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    for (const el of clone.querySelectorAll("[data-ocs-tab], #ocs-root")) el.remove();
    const nav = clone.querySelector('nav[aria-label="Pull request navigation"]');
    const tab = nav?.querySelector(`a[href="${href}"]`) ?? null;
    if (tab) {
      tab.removeAttribute("class");
      tab.removeAttribute("aria-current");
      tab.removeAttribute("aria-selected");
    }
    return clone.innerHTML;
  }, handoffHref);
}

// Anchors in the Pull request navigation that visually read as selected.
export async function selectedTabHandles(page: Page): Promise<{ total: number; injected: number }> {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Pull request navigation"]');
    const anchors = Array.from(nav?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    const looksSelected = (a: HTMLAnchorElement): boolean => {
      const current = a.getAttribute("aria-current");
      if (current !== null && current !== "false") return true;
      if (a.getAttribute("aria-selected") === "true") return true;
      return a.className.split(/\s+/).some((t) => t.toLowerCase().includes("selected"));
    };
    const selected = anchors.filter(looksSelected);
    return { total: selected.length, injected: selected.filter((a) => a.hasAttribute("data-ocs-tab")).length };
  });
}
