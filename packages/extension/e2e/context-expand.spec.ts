import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const STORE_PATH = "src/limiter/store.ts";
const GAP_BEFORE = '[data-testid="ocs-gap-before-h_e3c6f286966c"]';
const GAP_AFTER = '[data-testid="ocs-gap-after-h_e3c6f286966c"]';

test("the before gap of the store hunk expands the real head lines 1-6", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  const gap = page.locator(GAP_BEFORE);
  await expect(gap).toBeVisible();
  await gap.getByText("Expand 6 unchanged lines").click();

  const rows = gap.locator(".ocs-urow");
  await expect(rows).toHaveCount(6);
  await expect(gap).toContainText('import type { RateLimitPolicy } from "./policy.ts";');
  await expect(gap).toContainText("export class RedisStore {");

  const firstNums = await rows.first().locator(".ocs-unum").allInnerTexts();
  expect(firstNums).toEqual(["1", "1"]);

  // revealed context shares the monospace font of the hunk rows (one container/font)
  const fonts = await page.evaluate(() => {
    const sr = (document.getElementById("ocs-root") as HTMLElement).shadowRoot as ShadowRoot;
    const gapCode = sr.querySelector('[data-testid="ocs-gap-before-h_e3c6f286966c"] .ocs-ucode');
    const hunkCode = sr.querySelector('[data-testid="ocs-hunk-h_e3c6f286966c"] .ocs-ucode');
    return {
      gap: gapCode ? getComputedStyle(gapCode).fontFamily : "",
      hunk: hunkCode ? getComputedStyle(hunkCode).fontFamily : "",
    };
  });
  expect(fonts.gap).not.toBe("");
  expect(fonts.gap).toBe(fonts.hunk);
});

test("the end-of-file gap is hidden once the file is fetched and nothing remains", async ({ context }) => {
  const calls: Array<{ path: string; ref: string }> = [];
  await routeGitHub(context, { onContents: (path, ref) => calls.push({ path, ref }) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  // the store hunk ends at the file's last line, so the after-gap has nothing to reveal
  await expect(page.locator(GAP_AFTER)).toBeVisible();
  await page.locator(GAP_BEFORE).getByText("Expand 6 unchanged lines").click();
  await expect(page.locator(`${GAP_BEFORE} .ocs-urow`)).toHaveCount(6);

  await expect(page.locator(GAP_AFTER)).toHaveCount(0);
  expect(calls.filter((c) => c.path === STORE_PATH && c.ref === HEAD_SHA)).toHaveLength(1);
});

test("the fetched file is cached across a collapse and re-expand", async ({ context }) => {
  const calls: Array<{ path: string; ref: string }> = [];
  await routeGitHub(context, { onContents: (path, ref) => calls.push({ path, ref }) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  await page.locator(GAP_BEFORE).getByText("Expand 6 unchanged lines").click();
  await expect(page.locator(`${GAP_BEFORE} .ocs-urow`)).toHaveCount(6);

  // move the active hunk off the store file so its section is free to collapse
  await page.keyboard.press("j");
  await page.locator('[data-testid="ocs-file-toggle-0"]').click();
  await expect(page.locator(GAP_BEFORE)).toHaveCount(0);
  await page.locator('[data-testid="ocs-file-toggle-0"]').click();
  await page.locator(GAP_BEFORE).getByText("Expand 6 unchanged lines").click();
  await expect(page.locator(`${GAP_BEFORE} .ocs-urow`)).toHaveCount(6);

  expect(calls.filter((c) => c.path === STORE_PATH && c.ref === HEAD_SHA)).toHaveLength(1);
});

test("a 404 on contents shows Context unavailable and leaves the workspace usable", async ({ context }) => {
  await routeGitHub(context, { contentsStatus: 404 });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);

  await page.locator(GAP_BEFORE).getByText("Expand 6 unchanged lines").click();
  await expect(page.locator(`${GAP_BEFORE} [data-testid="ocs-gap-error"]`)).toHaveText("Context unavailable");

  await page.locator('[data-testid="ocs-layer-layer-policy"]').click();
  await expect(page).toHaveURL(/#changestack\/layer\/layer-policy/);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toHaveText("Rate limit policy model");
});

test("I3: expanding context blocks no request through the offline guard", async ({ context, blockedRequests }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await page.locator(GAP_BEFORE).getByText("Expand 6 unchanged lines").click();
  await expect(page.locator(`${GAP_BEFORE} .ocs-urow`)).toHaveCount(6);
  expect(blockedRequests).toEqual([]);
});
