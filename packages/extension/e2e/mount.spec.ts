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

test("T4 + I4: the injected tab joins the native tab list as the last, unselected tab", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator(NAV_TAB)).toHaveCount(1);

  const placement = await page.evaluate(() => {
    const bar = document.querySelector('nav[aria-label="Pull request navigation"]') as Element;
    const native = Array.from(bar.querySelectorAll<HTMLAnchorElement>("a")).filter(
      (a) => !a.hasAttribute("data-ocs-tab"),
    );
    const files = native[native.length - 1];
    const tab = document.querySelector("a[data-ocs-tab]") as HTMLAnchorElement;
    const unselected = native.find((a) => !a.hasAttribute("aria-current")) as HTMLAnchorElement;
    return {
      filesText: (files.textContent ?? "").trim(),
      sameParent: tab.parentElement === files.parentElement,
      parentIsBar: tab.parentElement === bar,
      isLast: files.parentElement?.lastElementChild === tab,
      afterFiles: tab.previousElementSibling === files,
      className: tab.className,
      unselectedClassName: unselected.className,
      copiedSelectedState: tab.hasAttribute("aria-current") || /\bselected__/.test(tab.className),
    };
  });

  expect(placement.filesText).toContain("Files changed");
  expect(placement.sameParent).toBe(true);
  expect(placement.parentIsBar).toBe(false);
  expect(placement.isLast).toBe(true);
  expect(placement.afterFiles).toBe(true);
  expect(placement.className).toBe(placement.unselectedClassName);
  expect(placement.copiedSelectedState).toBe(false);
});

test("T4: re-injects the tab after a React re-render removes it", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator(TAB)).toHaveCount(1);
  await page.evaluate(() => document.querySelector("a[data-ocs-tab]")?.remove());
  await expect(page.locator(TAB)).toHaveCount(1);
});

// isolate each nav event: replacing <body> detaches the DOM observer, so only the fired event re-runs the route check (pushState itself fires navigatesuccess, so turbo:load is tested with no URL change)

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

  // swap in the PR document and detach the observer while still on the repo-home URL so it cannot mount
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
  // the content script boots at document_idle, so baseline the DOM at DOMContentLoaded before it runs
  await page.addInitScript(() => {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        (window as unknown as { __ocsBaseline: string }).__ocsBaseline = document.documentElement.outerHTML;
      },
      { once: true },
    );
  });
  await page.goto(`https://github.com/${OWNER}/${REPO}`);

  const baseline = await page.evaluate(() => (window as unknown as { __ocsBaseline: string }).__ocsBaseline);
  expect(baseline).toBeTruthy();
  await page.waitForTimeout(2500);
  const after = await page.evaluate(() => document.documentElement.outerHTML);

  expect(after).toBe(baseline);
  await expect(page.locator(TAB)).toHaveCount(0);
  await expect(page.locator("#ocs-root")).toHaveCount(0);
  expect(await page.locator('[data-ocs-tab], #ocs-root, [id^="ocs-"]').count()).toBe(0);

  const msgCount = await serviceWorker.evaluate(() => (globalThis as { __ocsMsgCount?: number }).__ocsMsgCount ?? -1);
  expect(msgCount).toBe(0);
  expect(networkRequests, networkRequests.join("\n")).toEqual([]);
});
