import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("5.6: v advances the active hunk and updates the route via replaceState", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  const first = "h_e3c6f286966c";
  const second = "h_7e49996fa0d9";

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}&hunk=${first}`);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toHaveText("Token store and session middleware");
  expect(await page.evaluate(() => location.hash)).toContain(`hunk=${first}`);

  const historyLengthBefore = await page.evaluate(() => history.length);
  await page.keyboard.press("v");

  await expect.poll(async () => page.evaluate(() => location.hash)).toContain(`hunk=${second}`);
  expect(await page.evaluate(() => location.hash)).not.toContain(`hunk=${first}`);
  expect(await page.evaluate(() => history.length)).toBe(historyLengthBefore);
});
