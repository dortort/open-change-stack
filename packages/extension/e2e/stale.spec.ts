import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const MOVED_HEAD = "0000000000000000000000000000000000000000";

test("I1/stale: a moved head shows the stale banner and disables submit", async ({ context }) => {
  await routeGitHub(context, { headSha: MOVED_HEAD });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-stale"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeDisabled();
});

test("I1: a live hunk missing from the artifact appears under Remaining changes", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-layer-client-remaining"]')).toBeVisible();
});

test("a diff that fails to load shows the error panel with sign-in", async ({ context }) => {
  await routeGitHub(context, { diffStatus: 404 });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-error"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-signin"]').first()).toBeVisible();
});
