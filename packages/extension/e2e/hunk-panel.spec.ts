import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, test, testSupportArtifact } from "./support.ts";

async function v11Page(): Promise<string> {
  return pageWithArtifact(testSupportArtifact("sample-v1_1.artifact.json"));
}

test("the Hunks tab lists cards with their complexity chips", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await expect(page.locator('[data-testid="ocs-hunk-panel"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-hunk-complexity-h_e3c6f286966c"]')).toHaveText("Medium");
  await expect(page.locator('[data-testid="ocs-hunk-complexity-h_7e49996fa0d9"]')).toHaveText("Low");

  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await expect(page.locator('[data-testid="ocs-hunk-complexity-h_5d294a9d3784"]')).toHaveText("High");
});

test("the Low filter leaves only the low-complexity hunk", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await page.locator('[data-testid="ocs-hunk-filter-low"]').click();
  await expect(page.locator('[data-testid="ocs-hunk-card-h_7e49996fa0d9"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-hunk-card-h_e3c6f286966c"]')).toHaveCount(0);
});

test("the card Comment button opens the composer for that hunk", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await page.locator('[data-testid="ocs-hunk-card-comment-h_e3c6f286966c"]').click();
  await expect(page.locator('[data-testid="ocs-composer"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-composer"] strong').first()).toContainText("src/limiter/store.ts");
});

test("the card open button scrolls to and pulses the center hunk", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await page.locator('[data-testid="ocs-hunk-card-open-h_7e49996fa0d9"]').click();
  await expect(page.locator('[data-testid="ocs-hunk-h_7e49996fa0d9"]')).toHaveAttribute("data-pulse", "1");
});

test("reselecting the same finding reopens the Findings tab", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  // select the finding, then move to the Hunks tab
  await page.keyboard.press("Shift+J");
  await expect(page.locator('[data-testid="ocs-panel-tab-findings"]')).toHaveAttribute("aria-selected", "true");
  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await expect(page.locator('[data-testid="ocs-panel-tab-hunks"]')).toHaveAttribute("aria-selected", "true");

  // reselecting the same finding returns to Findings and reveals its queue button
  await page.keyboard.press("Shift+J");
  await expect(page.locator('[data-testid="ocs-panel-tab-findings"]')).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-testid="ocs-queue-finding-burst"]')).toBeVisible();
});

test("layer-core defaults to the Findings tab with a queueable finding", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-panel-tab-findings"]')).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-testid="ocs-queue-finding-burst"]')).toBeEnabled();
});
