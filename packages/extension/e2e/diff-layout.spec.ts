import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const STORE_HUNK = '[data-testid="ocs-hunk-h_e3c6f286966c"]';

test("the file header pins to the center top while the section scrolls", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator(STORE_HUNK)).toBeVisible();

  const result = await page.evaluate(() => {
    const sr = (document.getElementById("ocs-root") as HTMLElement).shadowRoot as ShadowRoot;
    const center = sr.querySelector('[data-testid="ocs-center"]') as HTMLElement;
    const section = sr.querySelector('[data-testid="ocs-file-0"]') as HTMLElement;
    const head = section.querySelector(".ocs-file-head") as HTMLElement;
    const cTop = center.getBoundingClientRect().top;
    const sTop = section.getBoundingClientRect().top;
    center.scrollTop += sTop - cTop + 80;
    const c = center.getBoundingClientRect();
    const h = head.getBoundingClientRect();
    const s = section.getBoundingClientRect();
    const contentTop = c.top + Number.parseFloat(getComputedStyle(center).paddingTop);
    return {
      delta: h.top - contentTop,
      sectionTop: s.top,
      sectionBottom: s.bottom,
      contentTop,
    };
  });

  expect(result.sectionTop).toBeLessThan(result.contentTop);
  expect(result.sectionBottom).toBeGreaterThan(result.contentTop);
  expect(Math.abs(result.delta)).toBeLessThanOrEqual(1);
});

test("a long file path keeps the one-line header off a deep-link target", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 520, height: 600 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator(STORE_HUNK)).toBeVisible();

  const result = await page.evaluate(
    () =>
      new Promise<{ hunkHeadTop: number; fileHeadBottom: number; headHeight: number }>((resolve) => {
        const sr = (document.getElementById("ocs-root") as HTMLElement).shadowRoot as ShadowRoot;
        const section = sr.querySelector('[data-testid="ocs-file-0"]') as HTMLElement;
        const path = section.querySelector(".ocs-file-path") as HTMLElement;
        path.textContent = `src/${"deeply/nested/".repeat(40)}really-long-renamed-module-name.ts`;
        const hunk = sr.querySelector('[data-testid="ocs-hunk-h_e3c6f286966c"]') as HTMLElement;
        hunk.scrollIntoView({ block: "start" });
        requestAnimationFrame(() => {
          const head = section.querySelector(".ocs-file-head") as HTMLElement;
          const hunkHead = hunk.querySelector(".ocs-hunk-head") as HTMLElement;
          const headRect = head.getBoundingClientRect();
          resolve({
            hunkHeadTop: hunkHead.getBoundingClientRect().top,
            fileHeadBottom: headRect.bottom,
            headHeight: headRect.height,
          });
        });
      }),
  );
  expect(result.headHeight).toBeLessThan(60);
  expect(result.hunkHeadTop).toBeGreaterThanOrEqual(result.fileHeadBottom - 1);
});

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
