import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import {
  expect,
  HEAD_SHA,
  PR_URL,
  pageWithArtifact,
  routeGitHub,
  sampleArtifact,
  test,
  testSupportArtifact,
} from "./support.ts";

// A finding declared in layer-policy whose line sits in layer-core's second
// hunk (src/middleware/auth.ts, new lines 5-11), so its owner differs from its
// declared layer and its hunk is not the layer's first.
const AUTH_HUNK = "h_7e49996fa0d9";
function withAuthFinding(): ChangeStackArtifactV1 {
  const artifact = testSupportArtifact("sample-v1_1.artifact.json");
  artifact.findings.push({
    id: "finding-auth",
    severity: "minor",
    category: "correctness",
    title: "Session helper edge case",
    explanation: "An edge case in the relocated validateSession helper.",
    location: { file: "src/middleware/auth.ts", start_line: 7, end_line: 7, side: "RIGHT" },
    layer_id: "layer-policy",
  } as ChangeStackArtifactV1["findings"][number]);
  return artifact;
}

test("the overview panel lists every PR finding (regression: it showed No findings on main)", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  // NEGATIVE CONTROL: on main the overview panel rendered ocs-no-findings here
  await expect(page.locator('[data-testid="ocs-finding-finding-burst"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-no-findings"]')).toHaveCount(0);
});

test("the finding Layer button opens the finding's layer at its hunk", async ({ context }) => {
  await routeGitHub(context);
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-finding-layer-finding-burst"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("hunk=h_e3c6f286966c");
  await expect(page.locator('[data-testid="ocs-hunk-h_e3c6f286966c"]')).toHaveAttribute("data-pulse", "1");
});

test("the location button opens the finding's containing hunk across layers", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(withAuthFinding()) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await page.locator('[data-testid="ocs-finding-loc-finding-auth"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain(`hunk=${AUTH_HUNK}`);
  await expect(page.locator(`[data-testid="ocs-hunk-${AUTH_HUNK}"]`)).toHaveAttribute("data-pulse", "1");
});

test("Shift+J opens the finding's containing hunk across layers", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(withAuthFinding()) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  // finding-auth sorts first (declared layer-policy, order 1)
  await page.keyboard.press("Shift+J");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain(`hunk=${AUTH_HUNK}`);
  await expect(page.locator(`[data-testid="ocs-hunk-${AUTH_HUNK}"]`)).toHaveAttribute("data-pulse", "1");
});

test("a search result opens the finding's containing hunk across layers", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(withAuthFinding()) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator('[data-testid="ocs-search"]')).toBeVisible();
  await page.locator('[data-testid="ocs-search-input"]').fill("validateSession");
  await page.locator('[data-testid="ocs-search-result-finding:finding-auth"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain(`hunk=${AUTH_HUNK}`);
  await expect(page.locator(`[data-testid="ocs-hunk-${AUTH_HUNK}"]`)).toHaveAttribute("data-pulse", "1");
});

test("an artifact with no findings shows the pull-request empty text on the overview", async ({ context }) => {
  const artifact = sampleArtifact();
  artifact.findings = [];
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-no-findings"]')).toHaveText("No findings in this pull request.");
});

test("a long finding path stays inside the panel at wide and narrow widths (AA32)", async ({ context }) => {
  const artifact = sampleArtifact();
  const longPath = `src/${"a".repeat(120)}.ts`;
  const first = artifact.findings[0];
  if (first) first.location.file = longPath;
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();

  for (const width of [1280, 600]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
    const loc = page.locator('[data-testid="ocs-finding-loc-finding-burst"]');
    await expect(loc).toBeVisible();
    const locBox = await loc.boundingBox();
    const panelBox = await page.locator('[data-testid="ocs-panel"]').boundingBox();
    expect(locBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    if (locBox && panelBox) {
      expect(locBox.x + locBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});
