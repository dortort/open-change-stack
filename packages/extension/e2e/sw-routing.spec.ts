import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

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
