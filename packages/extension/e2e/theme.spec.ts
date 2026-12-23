import { expect, HEAD_SHA, PR_URL, routeGitHub, startDeviceFlow, test } from "./support.ts";

const HOST = "#ocs-root";

// Count light-DOM elements; the workspace and every Radix portal live inside #ocs-root's shadow root.
function lightDomCount(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll("*").length);
}

function headCount(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => document.head.childElementCount);
}

async function expectNoLeak(page: import("@playwright/test").Page, open: () => Promise<void>): Promise<void> {
  const nodes = await lightDomCount(page);
  const head = await headCount(page);
  await open();
  expect(await lightDomCount(page)).toBe(nodes);
  expect(await headCount(page)).toBe(head);
}

test("I4: opening each overlay adds no node outside the workspace host", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  // search palette
  await expectNoLeak(page, async () => {
    await page.keyboard.press("Control+k");
    await expect(page.locator('[data-testid="ocs-search"]')).toBeVisible();
  });
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-testid="ocs-search"]')).toHaveCount(0);

  // sign-in popover
  await expectNoLeak(page, async () => {
    await page.locator('[data-testid="ocs-signin-open"]').click();
    await expect(page.getByText("Sign in with GitHub")).toBeVisible();
  });
  await page.locator('[data-testid="ocs-signin-open"]').click();

  // tooltip on the snapshot sha
  await expectNoLeak(page, async () => {
    await page.getByText(/Analysed at/).hover();
    await expect(page.locator('[data-testid="ocs-sha-tooltip"]')).toBeVisible();
  });
  const tooltipWhere = await page.evaluate(() => {
    const root = document.getElementById("ocs-root") as HTMLElement | null;
    return {
      inShadow: !!root?.shadowRoot?.querySelector('[data-testid="ocs-sha-tooltip"]'),
      inBody: !!document.body.querySelector('[data-testid="ocs-sha-tooltip"]'),
    };
  });
  expect(tooltipWhere.inShadow).toBe(true);
  expect(tooltipWhere.inBody).toBe(false);

  // comment composer on a layer; wait for the diagram so the off-screen measure holder is already gone
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await page.waitForTimeout(300);
  await expectNoLeak(page, async () => {
    await page.locator('[data-testid="ocs-center"]').getByRole("button", { name: "Comment" }).first().click();
    await expect(page.locator('[data-testid="ocs-composer"]')).toBeVisible();
  });
});

test("the signed-out header is the same height as the signed-in one", async ({ context, serviceWorker }) => {
  await routeGitHub(context);
  await serviceWorker.evaluate(() => chrome.storage.local.set({ config: { clientId: "Iv1.shot", scope: "repo" } }));
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-signin-open"]')).toBeVisible();

  const headerHeight = (): Promise<number> =>
    page.locator(HOST).evaluate((root) => {
      const header = (root as HTMLElement).shadowRoot?.querySelector(".ocs-header");
      return header ? Math.round(header.getBoundingClientRect().height) : -1;
    });

  const signedOut = await headerHeight();
  expect(signedOut).toBe(48);

  await startDeviceFlow(page);
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

  const signedIn = await headerHeight();
  expect(signedIn).toBe(signedOut);
});

test("html[data-color-mode=dark] switches the workspace tokens", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const paper = (): Promise<string> =>
    page.locator(HOST).evaluate((root) => getComputedStyle(root).getPropertyValue("--paper").trim().toLowerCase());

  // the production build minifies #ffffff to #fff; the dark paper (#0f141a) cannot shrink
  expect(await paper()).toMatch(/^#(f{3}|f{6})$/);

  await page.evaluate(() => document.documentElement.setAttribute("data-color-mode", "dark"));
  await expect.poll(() => paper()).toBe("#0f141a");
});
