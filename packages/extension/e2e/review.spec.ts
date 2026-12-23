import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

async function nativeDom(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    for (const el of clone.querySelectorAll("[data-ocs-tab], #ocs-root")) el.remove();
    return clone.innerHTML;
  });
}

test("T4 + I4: sign in, queue a suggestion, submit atomically, native DOM untouched", async ({
  context,
  serviceWorker,
}) => {
  const graphqlCalls: Array<{ op: string; variables: Record<string, unknown>; token: string | null }> = [];
  await routeGitHub(context, {
    onGraphql: (op, variables, token) => graphqlCalls.push({ op, variables, token }),
  });

  // simulate a configured OAuth client id (release builds embed one; test builds do not)
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ config: { clientId: "Iv1.e2eclientid", scope: "repo" } }),
  );

  const page = await context.newPage();
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);
  const domClosedBefore = await nativeDom(page);

  // open the workspace on the layer that carries a finding
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator(`[data-testid="ocs-finding-finding-burst"]`)).toBeVisible();
  // signed out: submit disabled, sign-in offered in the header
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeDisabled();
  await expect(page.locator('[data-testid="ocs-signin"]').first()).toBeVisible();

  // Device Flow
  await page.getByText("Sign in with GitHub").click();
  await expect(page.locator('[data-testid="ocs-user-code"]')).toHaveText("WDJB-MJHT");
  await page.locator('[data-testid="ocs-copy-code"]').click();
  await expect(page.locator('[data-testid="ocs-copy-code"]')).toHaveText("Copied");
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toBe("WDJB-MJHT");

  // poll completes to signed-in and the workspace reloads
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="ocs-finding-finding-burst"]')).toBeVisible();

  // still disabled with zero drafts
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeDisabled();

  // queue a suggestion
  await page.locator(`[data-testid="ocs-queue-finding-burst"]`).click();
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 1");
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeEnabled();

  const domOpen = await nativeDom(page);

  // submit the atomic review
  await page.locator(`[data-testid="ocs-submit"]`).click();
  await expect(page.locator('[data-testid="ocs-submit"]')).toHaveText("Submitted 1 thread(s)");
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 0");

  const submits = graphqlCalls.filter((c) => c.op === "SubmitChangeStackReview");
  expect(submits).toHaveLength(1);
  const call = submits[0];
  if (!call) throw new Error("no submit call");
  expect(call.token).toBe("gho_test_token");
  expect(call.variables.commitOID).toBe(HEAD_SHA);
  expect((call.variables.threads as unknown[]).length).toBe(1);

  // exit and confirm the native DOM is byte-identical across the lifecycle
  await page.keyboard.press("Escape");
  await expect(page.locator("#ocs-root")).toHaveCount(0);
  const domClosedAfter = await nativeDom(page);
  expect(domOpen).toBe(domClosedBefore);
  expect(domClosedAfter).toBe(domClosedBefore);
});
