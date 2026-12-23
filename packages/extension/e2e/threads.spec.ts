import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

test("item 4: reply and resolve a review thread with the exact GraphQL requests", async ({
  context,
  serviceWorker,
}) => {
  const graphqlCalls: Array<{ op: string; variables: Record<string, unknown>; token: string | null }> = [];
  await routeGitHub(context, {
    onGraphql: (op, variables, token) => graphqlCalls.push({ op, variables, token }),
    threads: [
      {
        id: "RT_kwThread1",
        path: "src/limiter/store.ts",
        line: null,
        isOutdated: true,
        comments: [
          {
            id: "RTC_1",
            body: "please double-check this",
            author: "reviewer",
            createdAt: "2026-01-01T00:00:00Z",
            url: "https://github.com/c",
          },
        ],
      },
    ],
  });

  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ config: { clientId: "Iv1.e2eclientid", scope: "repo" } }),
  );

  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-signin"]').first()).toBeVisible();

  await page.getByText("Sign in with GitHub").click();
  await expect(page.locator('[data-testid="ocs-user-code"]')).toHaveText("WDJB-MJHT");
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

  // navigate the merged findings/threads list until the outdated thread opens in the panel
  const threadPanel = page.locator('[data-testid="ocs-thread"]');
  for (let i = 0; i < 20 && !(await threadPanel.isVisible()); i++) {
    await page.keyboard.press("Shift+J");
  }
  await expect(threadPanel).toBeVisible();

  // reply
  await page.locator('[data-testid="ocs-thread-reply"]').fill("thanks, addressed in the latest push");
  await page.locator('[data-testid="ocs-thread-reply-submit"]').click();
  await expect(page.getByTestId("ocs-thread-comment")).toHaveCount(2);

  // resolve
  await expect(page.locator('[data-testid="ocs-thread-resolve"]')).toHaveText("Resolve");
  await page.locator('[data-testid="ocs-thread-resolve"]').click();
  await expect(page.locator('[data-testid="ocs-thread-resolve"]')).toHaveText("Unresolve");

  const replies = graphqlCalls.filter((c) => c.op === "ReplyToReviewThread");
  expect(replies).toHaveLength(1);
  expect(replies[0]?.token).toBe("gho_test_token");
  expect(replies[0]?.variables).toEqual({
    threadId: "RT_kwThread1",
    body: "thanks, addressed in the latest push",
  });

  const resolves = graphqlCalls.filter((c) => c.op === "ResolveReviewThread");
  expect(resolves).toHaveLength(1);
  expect(resolves[0]?.token).toBe("gho_test_token");
  expect(resolves[0]?.variables).toEqual({ threadId: "RT_kwThread1" });

  expect(graphqlCalls.filter((c) => c.op === "UnresolveReviewThread")).toHaveLength(0);
});
