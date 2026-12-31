import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, test, testSupportArtifact } from "./support.ts";

async function v11Page(): Promise<string> {
  return pageWithArtifact(testSupportArtifact("sample-v1_1.artifact.json"));
}

async function shadowText(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(() => {
    const host = document.getElementById("ocs-root");
    return host?.shadowRoot?.textContent ?? "";
  });
}

test("a key-point hunk label is a button that opens the layer at that hunk", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  const ref = page.locator('[data-testid="ocs-overview-key-points"] [data-ocs-ref-hunk="h_e3c6f286966c"]');
  await expect(ref).toHaveText("src/limiter/store.ts lines 7-20");
  await expect(ref).toHaveAttribute("data-ocs-ref-layer", "layer-core");
  await ref.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("hunk=h_e3c6f286966c");
});

test("raw ids become labels, a path stays intact, and no raw hunk id text appears", async ({ context }) => {
  const artifact = testSupportArtifact("sample.artifact.json");
  artifact.overview.narrative =
    "Change h_e3c6f286966c lands in layer-policy and is tracked by finding-burst. The file src/layer-core/x.ts is untouched.";
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();

  const text = await shadowText(page);
  expect(text).not.toMatch(/h_[0-9a-f]{12}/);
  expect(text).toContain("src/layer-core/x.ts");
  expect(text).toContain("src/limiter/store.ts lines 7-20");
  expect(text).toContain("layer 1");
});

test("history grows on a reference click and a layer change but not on a card open", async ({ context }) => {
  await routeGitHub(context, { prPageHtml: await v11Page() });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);

  const before = await page.evaluate(() => history.length);
  await page.locator('[data-testid="ocs-overview-key-points"] [data-ocs-ref-hunk="h_e3c6f286966c"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-core");
  const afterRef = await page.evaluate(() => history.length);
  expect(afterRef).toBeGreaterThan(before);

  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  const beforeOpen = await page.evaluate(() => history.length);
  await page.locator('[data-testid="ocs-hunk-card-open-h_7e49996fa0d9"]').click();
  await expect(page.locator('[data-testid="ocs-hunk-h_7e49996fa0d9"]')).toHaveAttribute("data-pulse", "1");
  expect(await page.evaluate(() => history.length)).toBe(beforeOpen);

  const beforeLayer = await page.evaluate(() => history.length);
  await page.locator('[data-testid="ocs-layer-layer-policy"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("layer/layer-policy");
  expect(await page.evaluate(() => history.length)).toBeGreaterThan(beforeLayer);
});

test("re-clicking a reference to the current hunk re-scrolls it without a duplicate history entry", async ({
  context,
}) => {
  const artifact = testSupportArtifact("sample.artifact.json");
  const core = artifact.layers.find((l) => l.id === "layer-core");
  if (!core) throw new Error("no layer-core in fixture");
  core.rationale = "The middleware change h_7e49996fa0d9 is the focus of this layer.";
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  // a noncanonical deep link (hunk before sha) must still count as the current route
  await page.goto(`${PR_URL}#changestack/layer/layer-core?hunk=h_7e49996fa0d9&sha=${HEAD_SHA}`);

  const hunk = page.locator('[data-testid="ocs-hunk-h_7e49996fa0d9"]');
  await expect(hunk).toBeVisible();
  const ref = page.locator('.ocs-rationale [data-ocs-ref-hunk="h_7e49996fa0d9"]');
  await expect(ref).toHaveAttribute("data-ocs-ref-layer", "layer-core");

  // let the initial deep-link pulse clear before re-clicking
  await expect(hunk).not.toHaveAttribute("data-pulse", "1");

  const before = await page.evaluate(() => history.length);
  await ref.click();
  await expect(hunk).toHaveAttribute("data-pulse", "1");
  expect(await page.evaluate(() => history.length)).toBe(before);
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("hunk=h_7e49996fa0d9");
});
