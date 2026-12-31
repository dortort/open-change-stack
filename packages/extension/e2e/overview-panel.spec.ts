import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

test("the overview panel lists every PR finding (regression: it showed No findings on main)", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  // NEGATIVE CONTROL: on main the overview panel rendered ocs-no-findings here
  await expect(page.locator('[data-testid="ocs-finding-finding-burst"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-no-findings"]')).toHaveCount(0);
});

test("the finding Layer button opens the finding's layer", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-finding-layer-finding-burst"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();
});

test("an artifact with no findings shows the pull-request empty text on the overview", async ({ context }) => {
  const artifact = sampleArtifact();
  artifact.findings = [];
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-no-findings"]')).toHaveText("No findings in this pull request.");
});

test("a long finding path stays inside the panel at wide and narrow widths (AA32)", async ({ context }) => {
  const artifact = sampleArtifact();
  const longPath = `src/${"a".repeat(120)}.ts`;
  const first = artifact.findings[0];
  if (first) first.location.file = longPath;
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();

  for (const width of [1280, 600]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
    const loc = page.locator('[data-testid="ocs-finding-loc-finding-burst"]');
    await expect(loc).toBeVisible();
    const locBox = await loc.boundingBox();
    const panelBox = await page.locator('[data-testid="ocs-panel"]').boundingBox();
    expect(locBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    if (locBox && panelBox) {
      expect(locBox.x + locBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});
