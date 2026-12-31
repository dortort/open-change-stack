import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const STORE_HUNK = '[data-testid="ocs-hunk-h_e3c6f286966c"]';

test("diff hunks flow in the page with no inner scroll box and both gutters", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  const hunk = page.locator(STORE_HUNK);
  await expect(hunk).toBeVisible();

  const scrollable = await hunk.evaluate(
    (el) =>
      [el, ...Array.from(el.querySelectorAll("*"))].filter((n) => {
        const s = getComputedStyle(n as Element);
        const overflow = `${s.overflow} ${s.overflowX} ${s.overflowY}`;
        return /(auto|scroll)/.test(overflow) && (n as Element).scrollHeight > (n as Element).clientHeight;
      }).length,
  );
  expect(scrollable).toBe(0);

  const bothGutters = await hunk.evaluate((el) =>
    Array.from(el.querySelectorAll(".ocs-urow")).some((r) => {
      const n = r.querySelectorAll(".ocs-unum");
      return (n[0]?.textContent ?? "").trim() !== "" && (n[1]?.textContent ?? "").trim() !== "";
    }),
  );
  expect(bothGutters).toBe(true);
});

test("split mode renders two halves at 1280px and survives a reload", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  await page.locator('[data-testid="ocs-diff-mode-split"]').click();
  const hunk = page.locator(STORE_HUNK);
  await expect(hunk.locator(".ocs-srow").first()).toBeVisible();
  const sides = await hunk.locator(".ocs-srow").first().locator(".ocs-sside").count();
  expect(sides).toBe(2);

  await page.reload();
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-diff-mode-split"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(STORE_HUNK).locator(".ocs-srow").first()).toBeVisible();
});

test("split is disabled below 900px and its wrapper shows the tooltip", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  const split = page.locator('[data-testid="ocs-diff-mode-split"]');
  await expect(split).toBeDisabled();
  await expect(split).toHaveAttribute("aria-pressed", "false");

  const tip = page.locator('[data-testid="ocs-split-tip"]');
  await expect(tip).toBeHidden();
  await page.locator('[data-testid="ocs-split-tip-wrap"]').hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText("Split view needs a wider window");
});
