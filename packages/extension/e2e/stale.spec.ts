import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const MOVED_HEAD = "0000000000000000000000000000000000000000";

test("I1/stale: a moved head disables an otherwise-enabled submit and shows the banner", async ({
  context,
  serviceWorker,
}) => {
  let head = HEAD_SHA;
  await routeGitHub(context, { headSha: () => head });
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ config: { clientId: "Iv1.e2eclientid", scope: "repo" } }),
  );

  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  // sign in so submit is reachable
  await page.getByText("Sign in with GitHub").click();
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

  // queue a draft; with a matching head submit is enabled and no stale banner shows
  await page.locator('[data-testid="ocs-queue-finding-burst"]').click();
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 1");
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeEnabled();
  await expect(page.locator('[data-testid="ocs-stale"]')).toHaveCount(0);

  // the PR head moves; reloading re-reads it through gh.prState
  head = MOVED_HEAD;
  await page.reload();
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

  // the draft survives (same artifact head), but the stale head now blocks submit
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 1");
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
