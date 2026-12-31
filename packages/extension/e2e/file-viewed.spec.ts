import { expect, HEAD_SHA, OWNER, PR_NUMBER, PR_URL, REPO, routeGitHub, test } from "./support.ts";

const VIEWED_KEY = `viewed:${OWNER}/${REPO}#${PR_NUMBER}`;

test("the file Viewed checkbox marks every hunk of the file and persists across a reload", async ({
  context,
  serviceWorker,
}) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);

  await expect(page.locator('[data-testid="ocs-progress"]')).toHaveText("0");

  const checkbox = page.locator('[data-testid="ocs-file-viewed-0"]');
  await expect(checkbox).toHaveAttribute("data-state", "unchecked");
  await checkbox.click();
  await expect(checkbox).toHaveAttribute("data-state", "checked");

  await expect(page.locator('[data-testid="ocs-progress"]')).toHaveText("1");
  await expect(page.locator('[data-testid="ocs-hunk-viewed-h_5d294a9d3784"]')).toHaveAttribute("data-state", "checked");

  const stored = await serviceWorker.evaluate(
    (key) =>
      new Promise<unknown>((resolve) => {
        chrome.storage.sync.get(key, (r) => resolve(r[key]));
      }),
    VIEWED_KEY,
  );
  expect(stored).toEqual(["h_5d294a9d3784"]);

  await page.reload();
  await expect(page.locator('[data-testid="ocs-file-viewed-0"]')).toHaveAttribute("data-state", "checked");
  await expect(page.locator('[data-testid="ocs-progress"]')).toHaveText("1");
});
