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

  await page.getByText("Sign in with GitHub").click();
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

  await page.locator('[data-testid="ocs-queue-finding-burst"]').click();
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 1");
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeEnabled();
  await expect(page.locator('[data-testid="ocs-stale"]')).toHaveCount(0);

  head = MOVED_HEAD;
  await page.reload();
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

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

  // the error host must cover the native PR content, not sit transparent over it (contract 5.4)
  const hostBg = await page.evaluate(() => {
    const host = document.getElementById("ocs-root");
    return host ? getComputedStyle(host).backgroundColor : "";
  });
  expect(hostBg).not.toBe("rgba(0, 0, 0, 0)");
  expect(hostBg).not.toBe("transparent");
});
