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

test("T4: mounts after a Turbo soft navigation and a Navigation API event", async ({ context }) => {
  await routeGitHub(context);
  const prBody = fixture("pr-page.html");
  const page = await context.newPage();
  await page.goto(`https://github.com/${OWNER}/${REPO}`);
  await expect(page.locator(TAB)).toHaveCount(0);

  await page.evaluate(
    ([path, html]) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      document.body.innerHTML = doc.body.innerHTML;
      history.pushState({}, "", path);
      window.dispatchEvent(new Event("turbo:load"));
    },
    [`/${OWNER}/${REPO}/pull/42`, prBody] as const,
  );
  await expect(page.locator(TAB)).toHaveCount(1);

  // Navigation API path: remove the tab, fire only navigatesuccess
  await page.evaluate(() => {
    document.querySelector("a[data-ocs-tab]")?.remove();
    const nav = (window as unknown as { navigation?: EventTarget }).navigation;
    nav?.dispatchEvent(new Event("navigatesuccess"));
  });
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

test("is inert on a non-pull-request route", async ({ context }) => {
  const apiHosts = new Set<string>();
  context.on("request", (req) => {
    if (req.url().includes("api.github.com")) apiHosts.add(req.url());
  });
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`https://github.com/${OWNER}/${REPO}`);
  await page.waitForTimeout(2000);
  await expect(page.locator(TAB)).toHaveCount(0);
  await expect(page.locator("#ocs-root")).toHaveCount(0);
  expect(apiHosts.size).toBe(0);
});
