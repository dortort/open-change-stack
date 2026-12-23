import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("T4: a deep link opens the layer and scrolls to the hunk", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}&hunk=h_e3c6f286966c`);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toHaveText("Token store and session middleware");
  await expect(page.locator('[data-testid="ocs-hunk-h_e3c6f286966c"]')).toBeVisible();
});

test("T4: an unknown layer falls back to the overview", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/does-not-exist?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
});

test("T4: clicking a diagram node pulses its linked hunk", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  const node = page.locator("[data-ocs-node]").first();
  await expect(node).toHaveCount(1);
  await node.dispatchEvent("click");
  const hunk = page.locator('[data-testid="ocs-hunk-h_5d294a9d3784"]');
  await expect(hunk).toHaveAttribute("data-pulse", "1");
  await expect(hunk).not.toHaveAttribute("data-pulse", "1", { timeout: 3000 });
});
