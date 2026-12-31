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
