import { expect, fixture, HEAD_SHA, OWNER, PR_URL, REPO, routeGitHub, test } from "./support.ts";

const TAB = "a[data-ocs-tab]";
const NAV_TAB = 'nav[aria-label="Pull request navigation"] a[data-ocs-tab]';

test("T4: injects the tab and mounts the shadow workspace", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator(NAV_TAB)).toHaveCount(1);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
});

test("T4: re-injects the tab after a React re-render removes it", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator(TAB)).toHaveCount(1);
  await page.evaluate(() => document.querySelector("a[data-ocs-tab]")?.remove());
  await expect(page.locator(TAB)).toHaveCount(1);
});

// Isolating a single navigation event is subtle because the content script's MutationObserver
// also re-runs the route check (debounced) on any DOM change, and reads location each tick.
// Two facts (verified on this Chromium): replacing the <body> node detaches that observer from
// the live tree, and history.pushState itself fires the Navigation API `navigatesuccess` event.
// So:
//  - Turbo: with no URL change (navigatesuccess cannot fire) and the observer quiesced, only
//    turbo:load can re-run the check — proven by the re-injection it alone produces.
//  - Navigation API: the observer is detached while still on the repo-home URL (so its pending
//    tick sees a non-PR path and does nothing), then the URL changes and navigatesuccess fires,
//    which is the only live path left to mount.

test("T4: turbo:load re-runs the route check (observer quiesced)", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator(TAB)).toHaveCount(1);

  // detach the observer by replacing the body, then let its last pending tick flush
  await page.evaluate((html) => {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    document.documentElement.replaceChild(document.importNode(parsed.body, true), document.body);
  }, fixture("pr-page.html"));
  await page.waitForTimeout(600);

  // removing the tab must NOT bring it back: the observer is detached from the new body
  await page.evaluate(() => document.querySelector("a[data-ocs-tab]")?.remove());
  await page.waitForTimeout(600);
  await expect(page.locator(TAB)).toHaveCount(0);

  // only turbo:load can re-inject now
  await page.evaluate(() => window.dispatchEvent(new Event("turbo:load")));
  await expect(page.locator(TAB)).toHaveCount(1);
});

test("T4: a Navigation API soft navigation from the repo home mounts the tab", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`https://github.com/${OWNER}/${REPO}`);
  await expect(page.locator(TAB)).toHaveCount(0);

  // swap in the PR document and detach the observer while still on the repo-home URL, so the
  // observer's pending tick sees a non-PR path and cannot mount
  await page.evaluate((html) => {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    document.documentElement.replaceChild(document.importNode(parsed.body, true), document.body);
  }, fixture("pr-page.html"));
  await page.waitForTimeout(600);
  await expect(page.locator(TAB)).toHaveCount(0);

  // now change the URL and fire navigatesuccess — the only live path that can mount
  await page.evaluate((path) => {
    history.pushState({}, "", path);
    const nav = (window as unknown as { navigation?: EventTarget }).navigation;
    nav?.dispatchEvent(new Event("navigatesuccess"));
  }, `/${OWNER}/${REPO}/pull/42`);
  await expect(page.locator(TAB)).toHaveCount(1);
});

test("T4: no payload comment means no tab", async ({ context }) => {
  const stripped = fixture("pr-page.html").replace(/<details>[\s\S]*?<\/details>/i, "");
  await routeGitHub(context, { prPageHtml: stripped });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await page.waitForTimeout(2500);
  await expect(page.locator(TAB)).toHaveCount(0);
  await expect(page.locator("#ocs-root")).toHaveCount(0);
});

test("T4: the content script is inert on a non-pull-request route", async ({ context, serviceWorker }) => {
  // (c) record every network request beyond the page's own document load
  const networkRequests: string[] = [];
  context.on("request", (req) => {
    const url = req.url();
    if (!/^https?:/.test(url)) return; // the extension's own chrome-extension:// code is not a request
    if (req.resourceType() === "document") return;
    networkRequests.push(`${req.resourceType()} ${url}`);
  });

  await routeGitHub(context);

  // (b) count any runtime message that reaches the service worker
  await serviceWorker.evaluate(() => {
    (globalThis as { __ocsMsgCount?: number }).__ocsMsgCount = 0;
    chrome.runtime.onMessage.addListener(() => {
      (globalThis as { __ocsMsgCount?: number }).__ocsMsgCount =
        ((globalThis as { __ocsMsgCount?: number }).__ocsMsgCount ?? 0) + 1;
    });
  });

  const page = await context.newPage();
  await page.goto(`https://github.com/${OWNER}/${REPO}`);

  // (a) snapshot the document and confirm the content script never mutates it
  const before = await page.evaluate(() => document.documentElement.outerHTML);
  await page.waitForTimeout(2500);
  const after = await page.evaluate(() => document.documentElement.outerHTML);

  expect(after).toBe(before);
  await expect(page.locator(TAB)).toHaveCount(0);
  await expect(page.locator("#ocs-root")).toHaveCount(0);
  expect(await page.locator('[data-ocs-tab], #ocs-root, [id^="ocs-"]').count()).toBe(0);

  const msgCount = await serviceWorker.evaluate(() => (globalThis as { __ocsMsgCount?: number }).__ocsMsgCount ?? -1);
  expect(msgCount).toBe(0);
  expect(networkRequests, networkRequests.join("\n")).toEqual([]);
});
