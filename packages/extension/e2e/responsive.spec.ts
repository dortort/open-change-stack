import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("item 2: layer rail and Submit stay reachable at 800px wide", async ({ context }) => {
  await routeGitHub(context);

  const page = await context.newPage();
  await page.setViewportSize({ width: 800, height: 720 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  const rail = page.locator('[data-testid="ocs-rail"]');
  await expect(rail).toBeVisible();

  await page.locator('[data-testid="ocs-layer-layer-policy"]').scrollIntoViewIfNeeded();
  await page.locator('[data-testid="ocs-layer-layer-policy"]').click();
  await expect(page).toHaveURL(/#changestack\/layer\/layer-policy/);

  const panel = page.locator('[data-testid="ocs-panel"]');
  await expect(panel).toBeVisible();
  const submit = page.locator('[data-testid="ocs-submit"]');
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeVisible();
});

test("AA32: rail, center and panel stack full width below 900px", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-center"]')).toBeVisible();

  const box = async (id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
    const b = await page.locator(`[data-testid="${id}"]`).boundingBox();
    if (!b) throw new Error(`no box for ${id}`);
    return b;
  };
  const rail = await box("ocs-rail");
  const center = await box("ocs-center");
  const panel = await box("ocs-panel");

  for (const region of [center, panel]) {
    expect(Math.abs(region.x - rail.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(region.width - rail.width)).toBeLessThanOrEqual(1);
  }
  expect(rail.y + rail.height).toBeLessThanOrEqual(center.y + 1);
  expect(center.y + center.height).toBeLessThanOrEqual(panel.y + 1);
});
