import {
  expect,
  HEAD_SHA,
  nativeDom,
  nativeDomIgnoringHandoff,
  PR_URL,
  routeGitHub,
  selectedNativeTabHref,
  selectedTabHandles,
  test,
} from "./support.ts";

interface InjectedState {
  injectedClass: string | null;
  injectedAria: string | null;
  markers: string[];
}

async function injectedState(page: import("@playwright/test").Page): Promise<InjectedState | null> {
  return page.evaluate(() => {
    const bar = document.querySelector('nav[aria-label="Pull request navigation"]');
    if (!bar) return null;
    const anchors = Array.from(bar.querySelectorAll<HTMLAnchorElement>("a"));
    const native = anchors.filter((a) => !a.hasAttribute("data-ocs-tab"));
    const injected = anchors.find((a) => a.hasAttribute("data-ocs-tab")) ?? null;
    const isSel = (a: HTMLAnchorElement): boolean => {
      const c = a.getAttribute("aria-current");
      if (c !== null && c !== "false") return true;
      return a.getAttribute("aria-selected") === "true";
    };
    const selected = native.find(isSel) ?? null;
    const reference = native.find((a) => !isSel(a)) ?? null;
    const refClasses = new Set((reference?.className ?? "").split(/\s+/).filter(Boolean));
    const markers = selected ? selected.className.split(/\s+/).filter((c) => c && !refClasses.has(c)) : [];
    return {
      injectedClass: injected?.className ?? null,
      injectedAria: injected?.getAttribute("aria-current"),
      markers,
    };
  });
}

test("AA69: selection is handed to the injected tab while open; native tab restored exactly on close", async ({
  context,
}) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);

  const handoffHref = await selectedNativeTabHref(page);
  if (!handoffHref) throw new Error("no selected native tab");

  const before = await injectedState(page);
  if (!before) throw new Error("no tab nav");
  expect(before.markers.length).toBeGreaterThan(0);
  // closed: the injected tab copies no selected state (AA57)
  expect(before.markers.some((m) => (before.injectedClass ?? "").split(/\s+/).includes(m))).toBe(false);
  expect(before.injectedAria).toBeNull();

  // closed: exactly one native tab looks selected, none injected
  expect(await selectedTabHandles(page)).toEqual({ total: 1, injected: 0 });

  const closedDom = await nativeDom(page);
  const normalizedBefore = await nativeDomIgnoringHandoff(page, handoffHref);

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const open = await injectedState(page);
  if (!open) throw new Error("no tab nav while open");
  // the injected tab carries GitHub's selected marker classes and aria-current
  const openClasses = (open.injectedClass ?? "").split(/\s+/);
  for (const marker of before.markers) expect(openClasses).toContain(marker);
  expect(open.injectedAria).toBe("page");

  // exactly one tab looks selected while open, and it is the injected one
  expect(await selectedTabHandles(page)).toEqual({ total: 1, injected: 1 });

  // while open, the only difference from the closed page is the three selection
  // attributes on the one recorded native tab
  const normalizedOpen = await nativeDomIgnoringHandoff(page, handoffHref);
  expect(normalizedOpen).toBe(normalizedBefore);

  await page.keyboard.press("Escape");
  await expect(page.locator("#ocs-root")).toHaveCount(0);

  // after close: the native DOM is byte-identical to the closed page, with no exceptions
  expect(await nativeDom(page)).toBe(closedDom);
  const after = await injectedState(page);
  if (!after) throw new Error("no tab nav after close");
  expect(after.injectedClass).toBe(before.injectedClass);
  expect(after.injectedAria).toBe(before.injectedAria);
  expect(await selectedTabHandles(page)).toEqual({ total: 1, injected: 0 });
});
