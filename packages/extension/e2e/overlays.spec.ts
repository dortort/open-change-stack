import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("Esc closes the search palette even though its input is autofocused", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  await page.keyboard.press("Control+k");
  await expect(page.locator('[data-testid="ocs-search"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-search-input"]')).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.locator('[data-testid="ocs-search"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
});
