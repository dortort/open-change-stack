import { BASE_SHA, expect, HEAD_SHA, OWNER, REPO, routeGitHub, test } from "./support.ts";

type RpcResult = { ok: true; data: { text: string } } | { ok: false; error: { code: string; message: string } };

async function sendFileContents(page: import("@playwright/test").Page, path: string, ref: string): Promise<RpcResult> {
  return page.evaluate(
    ({ owner, repo, path, ref }) =>
      new Promise<RpcResult>((resolve) => {
        chrome.runtime.sendMessage({ ocs: 1, req: { type: "gh.fileContents", owner, repo, path, ref } }, resolve);
      }),
    { owner: OWNER, repo: REPO, path, ref },
  );
}

test("gh.fileContents returns the head file text through the service worker", async ({ context, extensionId }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  const res = await sendFileContents(page, "src/limiter/store.ts", HEAD_SHA);
  expect(res.ok).toBe(true);
  if (res.ok) expect(res.data.text).toContain("RedisStore");
});

test("a ref mismatch maps to an HTTP 404 error", async ({ context, extensionId }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  const res = await sendFileContents(page, "src/limiter/store.ts", BASE_SHA);
  expect(res.ok).toBe(false);
  if (!res.ok) expect(res.error.code).toBe("HTTP");
});
