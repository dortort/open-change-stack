import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("I3: the workspace only ever contacts github.com and api.github.com", async ({ context }) => {
  const hosts = new Set<string>();
  await routeGitHub(context, { recordHosts: hosts });

  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await page.waitForTimeout(1500);

  const unexpected = [...hosts].filter((h) => h !== "github.com" && h !== "api.github.com");
  expect(unexpected, `unexpected hosts: ${unexpected.join(", ")}`).toEqual([]);
  expect(hosts.has("github.com")).toBe(true);
});
