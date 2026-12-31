import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, test, testSupportArtifact } from "./support.ts";

test("the rail shows stats and dependency chips that navigate (v1.1 payload)", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(testSupportArtifact("sample-v1_1.artifact.json")) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);

  await expect(page.locator('[data-testid="ocs-layer-stats-layer-core"]')).toContainText("files");
  const chip = page.locator('[data-testid="ocs-layer-dep-layer-core-layer-policy"]');
  await expect(chip).toHaveText("Layer 1");
  await chip.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-policy");
});

test("the rail shows no dependency chips for an old payload", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  await expect(page.locator('[data-testid^="ocs-layer-dep-"]')).toHaveCount(0);
});
