import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

interface NavState {
  nativeHtml: string[];
  injectedClass: string | null;
  injectedAria: string | null;
  markers: string[];
}

async function navState(page: import("@playwright/test").Page): Promise<NavState | null> {
  return page.evaluate(() => {
    const bar = document.querySelector('nav[aria-label="Pull request navigation"]');
    if (!bar) return null;
    const anchors = Array.from(bar.querySelectorAll<HTMLAnchorElement>("a"));
    const native = anchors.filter((a) => !a.hasAttribute("data-ocs-tab"));
    const injected = anchors.find((a) => a.hasAttribute("data-ocs-tab")) ?? null;
    const isSel = (a: HTMLAnchorElement): boolean => {
      const c = a.getAttribute("aria-current");
      return c !== null && c !== "false";
    };
    const selected = native.find(isSel) ?? null;
    const reference = native.find((a) => !isSel(a)) ?? null;
    const refClasses = new Set((reference?.className ?? "").split(/\s+/).filter(Boolean));
    const markers = selected ? selected.className.split(/\s+/).filter((c) => c && !refClasses.has(c)) : [];
    return {
      nativeHtml: native.map((a) => a.outerHTML),
      injectedClass: injected?.className ?? null,
      injectedAria: injected?.getAttribute("aria-current"),
      markers,
    };
  });
}

test("fix 1 + 3: the injected tab takes the selected styling while open; native tabs stay byte-identical", async ({
  context,
}) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);

  const before = await navState(page);
  if (!before) throw new Error("no tab nav");
  expect(before.markers.length).toBeGreaterThan(0);
  // closed: the injected tab copies no selected state (AA57)
  expect(before.markers.some((m) => (before.injectedClass ?? "").split(/\s+/).includes(m))).toBe(false);
  expect(before.injectedAria).toBeNull();

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const open = await navState(page);
  if (!open) throw new Error("no tab nav while open");
  // native tabs are untouched
  expect(open.nativeHtml).toEqual(before.nativeHtml);
  // the injected tab carries GitHub's selected marker classes and aria-current
  const openClasses = (open.injectedClass ?? "").split(/\s+/);
  for (const marker of before.markers) expect(openClasses).toContain(marker);
  expect(open.injectedAria).toBe("page");

  await page.keyboard.press("Escape");
  await expect(page.locator("#ocs-root")).toHaveCount(0);

  const after = await navState(page);
  if (!after) throw new Error("no tab nav after close");
  // native tabs still untouched; the injected tab is restored exactly
  expect(after.nativeHtml).toEqual(before.nativeHtml);
  expect(after.injectedClass).toBe(before.injectedClass);
  expect(after.injectedAria).toBe(before.injectedAria);
});
