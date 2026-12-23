import { expect, HEAD_SHA, OWNER, PR_URL, REPO, routeGitHub, test } from "./support.ts";

test("context.route intercepts service-worker fetches", async ({ context, serviceWorker }) => {
  expect(serviceWorker.url()).toContain("service-worker");

  const swRequests: string[] = [];
  context.on("request", (req) => {
    if (req.url().includes("api.github.com") && req.serviceWorker() !== null) {
      swRequests.push(req.url());
    }
  });

  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);

  await expect.poll(() => swRequests.length, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(swRequests.some((u) => u.includes("/pulls/42"))).toBe(true);
});

test("the fail-closed guard blocks every unrouted request from the page and the worker", async ({
  context,
  serviceWorker,
  blockedRequests,
}) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);

  const fromPage = await page.evaluate(() =>
    fetch("https://example.invalid/page").then(
      () => "ok",
      () => "blocked",
    ),
  );
  const fromWorker = await serviceWorker.evaluate(() =>
    fetch("https://example.invalid/sw").then(
      () => "ok",
      () => "blocked",
    ),
  );
  const unroutedUrl = `https://github.com/${OWNER}/${REPO}/unrouted`;
  const unroutedGithub = await page.evaluate(
    (url) =>
      fetch(url).then(
        () => "ok",
        () => "blocked",
      ),
    unroutedUrl,
  );

  expect(fromPage).toBe("blocked");
  expect(fromWorker).toBe("blocked");
  expect(unroutedGithub).toBe("blocked");

  expect(blockedRequests.some((b) => b.url === "https://example.invalid/page" && !b.fromServiceWorker)).toBe(true);
  expect(blockedRequests.some((b) => b.url === "https://example.invalid/sw" && b.fromServiceWorker)).toBe(true);
  expect(blockedRequests.some((b) => b.url === unroutedUrl)).toBe(true);
});
