import {
  expect,
  HEAD_SHA,
  nativeDom,
  nativeDomIgnoringHandoff,
  OWNER,
  PR_URL,
  REPO,
  routeGitHub,
  selectedNativeTabHref,
  selectedTabHandles,
  test,
} from "./support.ts";

interface TeardownState {
  nativeOuter: string | null;
  selected: number;
  injectedSelected: number;
  ocsRoot: number;
}

async function teardownAndRead(
  page: import("@playwright/test").Page,
  href: string,
  navPath: string | null,
): Promise<TeardownState> {
  return page.evaluate(
    ({ h, navPath }) => {
      if (navPath) {
        history.pushState(null, "", navPath);
        window.dispatchEvent(new PopStateEvent("popstate"));
      } else {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      }
      const nav = document.querySelector('nav[aria-label="Pull request navigation"]');
      const anchors = Array.from(nav?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
      const looksSelected = (a: HTMLAnchorElement): boolean => {
        const c = a.getAttribute("aria-current");
        if (c !== null && c !== "false") return true;
        if (a.getAttribute("aria-selected") === "true") return true;
        return a.className.split(/\s+/).some((t) => t.toLowerCase().includes("selected"));
      };
      return {
        nativeOuter: nav?.querySelector(`a[href="${h}"]`)?.outerHTML ?? null,
        selected: anchors.filter(looksSelected).length,
        injectedSelected: anchors.filter((a) => a.hasAttribute("data-ocs-tab") && looksSelected(a)).length,
        ocsRoot: document.querySelectorAll("#ocs-root").length,
      };
    },
    { h: href, navPath },
  );
}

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

  expect(await selectedTabHandles(page)).toEqual({ total: 1, injected: 0 });

  const closedDom = await nativeDom(page);
  const normalizedBefore = await nativeDomIgnoringHandoff(page, handoffHref);

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const open = await injectedState(page);
  if (!open) throw new Error("no tab nav while open");
  const openClasses = (open.injectedClass ?? "").split(/\s+/);
  for (const marker of before.markers) expect(openClasses).toContain(marker);
  expect(open.injectedAria).toBe("page");

  expect(await selectedTabHandles(page)).toEqual({ total: 1, injected: 1 });

  const normalizedOpen = await nativeDomIgnoringHandoff(page, handoffHref);
  expect(normalizedOpen).toBe(normalizedBefore);

  await page.keyboard.press("Escape");
  await expect(page.locator("#ocs-root")).toHaveCount(0);

  expect(await nativeDom(page)).toBe(closedDom);
  const after = await injectedState(page);
  if (!after) throw new Error("no tab nav after close");
  expect(after.injectedClass).toBe(before.injectedClass);
  expect(after.injectedAria).toBe(before.injectedAria);
  expect(await selectedTabHandles(page)).toEqual({ total: 1, injected: 0 });
});

test("AA69: pagehide while open restores the native tab and leaves exactly one selected", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);
  const href = await selectedNativeTabHref(page);
  if (!href) throw new Error("no selected native tab");
  const originalOuter = await page.evaluate(
    (h) => document.querySelector(`nav[aria-label="Pull request navigation"] a[href="${h}"]`)?.outerHTML ?? null,
    href,
  );

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const after = await teardownAndRead(page, href, null);
  expect(after.nativeOuter).toBe(originalOuter);
  expect(after.ocsRoot).toBe(0);
  expect(after.selected).toBe(1);
  expect(after.injectedSelected).toBe(0);
});

test("AA69: a route change away from the pull request restores the native tab", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);
  const href = await selectedNativeTabHref(page);
  if (!href) throw new Error("no selected native tab");
  const originalOuter = await page.evaluate(
    (h) => document.querySelector(`nav[aria-label="Pull request navigation"] a[href="${h}"]`)?.outerHTML ?? null,
    href,
  );

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const after = await teardownAndRead(page, href, `/${OWNER}/${REPO}`);
  expect(after.nativeOuter).toBe(originalOuter);
  expect(after.ocsRoot).toBe(0);
  expect(after.selected).toBe(1);
  expect(after.injectedSelected).toBe(0);
});
