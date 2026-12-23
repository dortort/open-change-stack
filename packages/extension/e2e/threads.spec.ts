import type { Page } from "@playwright/test";
import {
  expect,
  type GitHubRouteOptions,
  HEAD_SHA,
  PR_URL,
  type ReviewThreadSeed,
  routeGitHub,
  test,
} from "./support.ts";

function outdatedThread(id: string, path: string): ReviewThreadSeed {
  return {
    id,
    path,
    line: null,
    isOutdated: true,
    comments: [{ id: `${id}-c`, body: `seed ${id}`, author: "reviewer", createdAt: "2026-01-01T00:00:00Z", url: "u" }],
  };
}

async function signInWorkspace(
  context: import("@playwright/test").BrowserContext,
  serviceWorker: import("@playwright/test").Worker,
  opts: GitHubRouteOptions,
): Promise<Page> {
  await routeGitHub(context, opts);
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ config: { clientId: "Iv1.e2eclientid", scope: "repo" } }),
  );
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await page.getByText("Sign in with GitHub").click();
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });
  return page;
}

async function selectThreadByPath(page: Page, path: string): Promise<void> {
  const panel = page.locator('[data-testid="ocs-thread"]');
  for (let i = 0; i < 20; i++) {
    if (await panel.isVisible()) {
      const text = (await panel.textContent()) ?? "";
      if (text.includes(`Thread on ${path}`)) return;
    }
    await page.keyboard.press("Shift+J");
  }
  throw new Error(`could not select thread on ${path}`);
}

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

  const threadPanel = page.locator('[data-testid="ocs-thread"]');
  for (let i = 0; i < 20 && !(await threadPanel.isVisible()); i++) {
    await page.keyboard.press("Shift+J");
  }
  await expect(threadPanel).toBeVisible();

  await page.locator('[data-testid="ocs-thread-reply"]').fill("thanks, addressed in the latest push");
  await page.locator('[data-testid="ocs-thread-reply-submit"]').click();
  await expect(page.getByTestId("ocs-thread-comment")).toHaveCount(2);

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

test("fix 1: a confirmed reply survives navigating away from the thread and back", async ({
  context,
  serviceWorker,
}) => {
  const page = await signInWorkspace(context, serviceWorker, { threads: [outdatedThread("RT_A", "src/a.ts")] });

  await selectThreadByPath(page, "src/a.ts");
  await page.locator('[data-testid="ocs-thread-reply"]').fill("my persisted reply");
  await page.locator('[data-testid="ocs-thread-reply-submit"]').click();
  await expect(page.getByTestId("ocs-thread-comment")).toHaveCount(2);

  await page.keyboard.press("Shift+K");
  await expect(page.locator('[data-testid="ocs-thread"]')).toHaveCount(0);

  await page.keyboard.press("Shift+J");
  await expect(page.locator('[data-testid="ocs-thread"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-thread"]')).toContainText("my persisted reply");
  await expect(page.getByTestId("ocs-thread-comment")).toHaveCount(2);
});

test("fix 2: Shift+J after resolving the selected thread lands on the next thread, not the one after it", async ({
  context,
  serviceWorker,
}) => {
  const threads = ["p1.ts", "p2.ts", "p3.ts", "p4.ts"].map((p, i) => outdatedThread(`RT_${i}`, p));
  const page = await signInWorkspace(context, serviceWorker, { threads });

  await selectThreadByPath(page, "p2.ts");
  await page.locator('[data-testid="ocs-thread-resolve"]').click();
  await expect(page.locator('[data-testid="ocs-thread-resolve"]')).toHaveText("Unresolve");

  await page.keyboard.press("Shift+J");
  await expect(page.locator('[data-testid="ocs-thread"]')).toContainText("Thread on p3.ts");
  await expect(page.locator('[data-testid="ocs-thread"]')).not.toContainText("Thread on p4.ts");
});

test("fix 2: Shift+K after resolving the selected thread lands on the preceding thread", async ({
  context,
  serviceWorker,
}) => {
  const threads = ["p1.ts", "p2.ts", "p3.ts", "p4.ts"].map((p, i) => outdatedThread(`RT_${i}`, p));
  const page = await signInWorkspace(context, serviceWorker, { threads });

  await selectThreadByPath(page, "p2.ts");
  await page.locator('[data-testid="ocs-thread-resolve"]').click();
  await expect(page.locator('[data-testid="ocs-thread-resolve"]')).toHaveText("Unresolve");

  await page.keyboard.press("Shift+K");
  await expect(page.locator('[data-testid="ocs-thread"]')).toContainText("Thread on p1.ts");
});

test("item 7: review threads are reachable by pointer, including the outdated bucket", async ({
  context,
  serviceWorker,
}) => {
  const page = await signInWorkspace(context, serviceWorker, {
    threads: [
      {
        id: "RT_live",
        path: "src/limiter/store.ts",
        line: 10,
        diffSide: "RIGHT",
        comments: [
          { id: "RT_live-c", body: "please recheck", author: "reviewer", createdAt: "2026-01-01T00:00:00Z", url: "u" },
        ],
      },
      outdatedThread("RT_old", "src/gone.ts"),
    ],
  });

  // open the layer the live thread maps to; the thread list offers it without any keyboard use
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });

  const liveEntry = page.locator('[data-testid="ocs-thread-entry-RT_live"]');
  await expect(liveEntry).toBeVisible();
  await liveEntry.click();
  await expect(page.locator('[data-testid="ocs-thread"]')).toContainText("Thread on src/limiter/store.ts:10");

  // the outdated bucket is reachable by pointer too
  const oldEntry = page.locator('[data-testid="ocs-thread-entry-RT_old"]');
  await expect(oldEntry).toBeVisible();
  await oldEntry.click();
  await expect(page.locator('[data-testid="ocs-thread"]')).toContainText("Thread on src/gone.ts (outdated)");
});

test("item 2: Esc in the thread reply field does not exit the workspace", async ({ context, serviceWorker }) => {
  const page = await signInWorkspace(context, serviceWorker, { threads: [outdatedThread("RT_x", "src/x.ts")] });

  await page.locator('[data-testid="ocs-thread-entry-RT_x"]').click();
  const reply = page.locator('[data-testid="ocs-thread-reply"]');
  await reply.click();
  await reply.fill("typing a reply");
  await expect(reply).toBeFocused();

  await page.keyboard.press("Escape");

  await expect(page.locator("#ocs-root")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-thread"]')).toBeVisible();
});
