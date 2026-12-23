import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import type { BrowserContext } from "@playwright/test";
import {
  BASE_SHA,
  expect,
  fixture,
  HEAD_SHA,
  OWNER,
  pageWithArtifact,
  pageWithRefEnvelope,
  REPO,
  sampleArtifact,
  test,
} from "./support.ts";

const PR_A = 42;
const PR_B = 43;
const OVERVIEW = '[data-testid="ocs-overview"]';

function artifactFor(prNumber: number, headline: string): ChangeStackArtifactV1 {
  const artifact = sampleArtifact();
  artifact.snapshot.pr_number = prNumber;
  artifact.overview.headline = headline;
  return artifact;
}

async function routeBoth(context: BrowserContext, pages: Record<number, string>): Promise<void> {
  const diff = fixture("pr-page.diff");

  for (const prNumber of [PR_A, PR_B]) {
    await context.route(`https://github.com/${OWNER}/${REPO}/pull/${prNumber}*`, async (route) => {
      await route.fulfill({ status: 200, contentType: "text/html", body: pages[prNumber] });
    });
  }

  await context.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const accept = req.headers().accept ?? "";
    if (url.pathname.startsWith(`/repos/${OWNER}/${REPO}/git/blobs/`)) {
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      return;
    }
    for (const prNumber of [PR_A, PR_B]) {
      if (url.pathname === `/repos/${OWNER}/${REPO}/pulls/${prNumber}`) {
        if (accept.includes("diff")) {
          await route.fulfill({ status: 200, contentType: "text/plain", body: diff });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            number: prNumber,
            head: { sha: HEAD_SHA },
            base: { sha: BASE_SHA },
            node_id: `PR_${prNumber}`,
          }),
        });
        return;
      }
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
}

async function softNavigate(page: import("@playwright/test").Page, prNumber: number): Promise<void> {
  await page.evaluate(
    ({ path }) => {
      history.pushState({}, "", path);
      const nav = (window as unknown as { navigation?: EventTarget }).navigation;
      nav?.dispatchEvent(new Event("navigatesuccess"));
    },
    { path: `/${OWNER}/${REPO}/pull/${prNumber}#changestack/overview?sha=${HEAD_SHA}` },
  );
}

async function settleDom(page: import("@playwright/test").Page, html: string): Promise<void> {
  await page.evaluate((body) => {
    const parsed = new DOMParser().parseFromString(body, "text/html");
    document.documentElement.replaceChild(document.importNode(parsed.body, true), document.body);
  }, html);
}

async function traverse(
  page: import("@playwright/test").Page,
  direction: "back" | "forward",
  expectedPath: string,
): Promise<void> {
  await page.evaluate((dir) => {
    if (dir === "back") history.back();
    else history.forward();
  }, direction);
  await page.waitForFunction((p) => location.pathname === p, expectedPath);
}

test("AA20: a soft navigation between two pull requests never shows the previous PR's payload", async ({ context }) => {
  const pageA = await pageWithArtifact(artifactFor(PR_A, "ALPHA pull request headline"));
  const pageB = await pageWithArtifact(artifactFor(PR_B, "BETA pull request headline"));
  await routeBoth(context, { [PR_A]: pageA, [PR_B]: pageB });

  const page = await context.newPage();
  await page.goto(`https://github.com/${OWNER}/${REPO}/pull/${PR_A}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator(OVERVIEW)).toContainText("ALPHA pull request headline");

  // soft-navigate to PR B while the DOM still holds PR A's bot comment
  await softNavigate(page, PR_B);
  await expect(page.locator(OVERVIEW)).toContainText("BETA pull request headline");
  await expect(page.locator(OVERVIEW)).not.toContainText("ALPHA");

  // PR B's DOM settles, then a real Back traversal returns to PR A while the DOM still holds PR B
  await settleDom(page, pageB);
  await traverse(page, "back", `/${OWNER}/${REPO}/pull/${PR_A}`);
  await expect(page.locator(OVERVIEW)).toContainText("ALPHA pull request headline");
  await expect(page.locator(OVERVIEW)).not.toContainText("BETA");

  // PR A's DOM settles, then a real Forward traversal returns to PR B while the DOM still holds PR A
  await settleDom(page, pageA);
  await traverse(page, "forward", `/${OWNER}/${REPO}/pull/${PR_B}`);
  await expect(page.locator(OVERVIEW)).toContainText("BETA pull request headline");
  await expect(page.locator(OVERVIEW)).not.toContainText("ALPHA");
});

test("AA20: a new PR with no payload gets no tab, even while the stale DOM holds a blob comment whose fetch fails", async ({
  context,
}) => {
  const pageA = pageWithRefEnvelope(artifactFor(PR_A, "ALPHA pull request headline"), "blobsha_a");
  const pageB = fixture("pr-page.html").replace(/<details>[\s\S]*?<\/details>/i, "");
  await routeBoth(context, { [PR_A]: pageA, [PR_B]: pageB });

  const page = await context.newPage();
  await page.goto(`https://github.com/${OWNER}/${REPO}/pull/${PR_A}#changestack/overview?sha=${HEAD_SHA}`);
  // PR A's blob fetch fails, so A shows the error workspace with a tab and the DOM holds A's blob comment
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);
  await expect(page.locator('[data-testid="ocs-retry"]')).toBeVisible();

  // soft-navigate to PR B, which has no payload, while the DOM still holds PR A's blob comment
  await softNavigate(page, PR_B);
  await page.waitForTimeout(1500);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(0);
  await expect(page.locator("#ocs-root")).toHaveCount(0);
});
