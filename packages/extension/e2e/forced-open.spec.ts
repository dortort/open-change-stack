import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const STORE_HUNK = '[data-testid="ocs-hunk-h_e3c6f286966c"]';
const MIDDLEWARE_HUNK = '[data-testid="ocs-hunk-h_7e49996fa0d9"]';

test("fix 1: the first file of an unrouted layer is collapsible", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();
  await expect(page.locator(STORE_HUNK)).toBeVisible();

  const toggle0 = page.locator('[data-testid="ocs-file-toggle-0"]');
  await expect(toggle0).toBeEnabled();

  await toggle0.click();
  await expect(page.locator(STORE_HUNK)).toHaveCount(0);
  await toggle0.click();
  await expect(page.locator(STORE_HUNK)).toBeVisible();
});

test("fix 1: the file holding the routed hunk stays forced open while others collapse", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}&hunk=h_7e49996fa0d9`);
  await expect(page.locator(MIDDLEWARE_HUNK)).toBeVisible();

  await expect(page.locator('[data-testid="ocs-file-toggle-1"]')).toBeDisabled();
  await expect(page.locator('[data-testid="ocs-file-toggle-0"]')).toBeEnabled();

  const toggle0 = page.locator('[data-testid="ocs-file-toggle-0"]');
  await toggle0.click();
  await expect(page.locator(STORE_HUNK)).toHaveCount(0);
  await expect(page.locator(MIDDLEWARE_HUNK)).toBeVisible();
});
