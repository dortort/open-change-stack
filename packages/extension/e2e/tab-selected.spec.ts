import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

function selectionState(): { count: number; ocsSelected: boolean; conversationSelected: boolean } {
  const bar = document.querySelector('nav[aria-label="Pull request navigation"]');
  if (!bar) return { count: -1, ocsSelected: false, conversationSelected: false };
  const tabs = Array.from(bar.querySelectorAll<HTMLAnchorElement>("a"));
  const looksSelected = (a: HTMLAnchorElement): boolean => {
    const current = a.getAttribute("aria-current");
    return (current !== null && current !== "false") || /(?:^|\s)selected(?:__|\s|$)/.test(a.className);
  };
  const selected = tabs.filter(looksSelected);
  const conversation = tabs.find((a) => (a.textContent ?? "").trim() === "Conversation");
  return {
    count: selected.length,
    ocsSelected: selected.length === 1 && selected[0]?.hasAttribute("data-ocs-tab") === true,
    conversationSelected: conversation ? looksSelected(conversation) : false,
  };
}

test("fix 3: exactly one tab looks selected while open and the native tab is restored on close", async ({
  context,
}) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);

  // closed: GitHub's Conversation tab is the only selected tab
  const closedBefore = await page.evaluate(selectionState);
  expect(closedBefore.count).toBe(1);
  expect(closedBefore.conversationSelected).toBe(true);
  expect(closedBefore.ocsSelected).toBe(false);

  // open the workspace
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const open = await page.evaluate(selectionState);
  expect(open.count).toBe(1);
  expect(open.ocsSelected).toBe(true);
  expect(open.conversationSelected).toBe(false);

  // close the workspace and confirm the native selection is restored exactly
  await page.keyboard.press("Escape");
  await expect(page.locator("#ocs-root")).toHaveCount(0);

  const closedAfter = await page.evaluate(selectionState);
  expect(closedAfter.count).toBe(1);
  expect(closedAfter.conversationSelected).toBe(true);
  expect(closedAfter.ocsSelected).toBe(false);
});
