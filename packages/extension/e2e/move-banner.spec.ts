import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const RELOCATED_EDIT = "session.token.length === 0";

test("the move banner collapses relocated lines out of the hunk until Show edits", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  const banner = page.locator('[data-testid="ocs-move-banner"]');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("unchanged moved lines collapsed");

  const hunk = page.locator('[data-testid="ocs-hunk-h_7e49996fa0d9"]');
  await expect(hunk).toBeVisible();
  // the moved block is collapsed: its relocated edit is not rendered in the hunk
  await expect(hunk).not.toContainText(RELOCATED_EDIT);
  // the surrounding non-moved context still renders
  await expect(hunk).toContainText("validateSession");

  // Show edits reveals the relocated code, once, in the banner
  await page.locator('[data-testid="ocs-move-toggle"]').click();
  await expect(banner).toContainText(RELOCATED_EDIT);
  await expect(hunk).not.toContainText(RELOCATED_EDIT);
});
