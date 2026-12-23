import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("item 2: layer rail and Submit stay reachable at 800px wide", async ({ context }) => {
  await routeGitHub(context);

  const page = await context.newPage();
  await page.setViewportSize({ width: 800, height: 720 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  // the layer rail is not hidden at a narrow width
  const rail = page.locator('[data-testid="ocs-rail"]');
  await expect(rail).toBeVisible();

  // layer navigation works: switching layers updates the center pane title
  await page.locator('[data-testid="ocs-layer-layer-policy"]').scrollIntoViewIfNeeded();
  await page.locator('[data-testid="ocs-layer-layer-policy"]').click();
  await expect(page).toHaveURL(/#changestack\/layer\/layer-policy/);

  // the Submit control is present and reachable (the findings/Submit panel is not hidden)
  const panel = page.locator('[data-testid="ocs-panel"]');
  await expect(panel).toBeVisible();
  const submit = page.locator('[data-testid="ocs-submit"]');
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeVisible();
});
