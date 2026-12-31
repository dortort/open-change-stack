import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

async function openPolicyLayer(
  context: import("@playwright/test").BrowserContext,
  size?: { width: number; height: number },
) {
  const artifact = sampleArtifact();
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  if (size) await page.setViewportSize(size);
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await expect(page.locator(".ocs-diagram-canvas svg")).toBeVisible();
  return page;
}

test("zoom changes the canvas transform and fit restores it", async ({ context }) => {
  const page = await openPolicyLayer(context);
  const canvas = page.locator(".ocs-diagram-canvas").first();
  const initial = await canvas.evaluate((el) => (el as HTMLElement).style.transform);
  await page.locator('[data-testid="ocs-diagram-zoom-in"]').click();
  const zoomed = await canvas.evaluate((el) => (el as HTMLElement).style.transform);
  expect(zoomed).not.toBe(initial);
  await page.locator('[data-testid="ocs-diagram-fit"]').click();
  const fitted = await canvas.evaluate((el) => (el as HTMLElement).style.transform);
  expect(fitted).toBe(initial);
});

test("collapse hides the viewport and expand shows it", async ({ context }) => {
  const page = await openPolicyLayer(context);
  const viewport = page.locator(".ocs-diagram-viewport").first();
  const toggle = page.locator('[data-testid="ocs-diagram-collapse"]');
  await expect(viewport).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(viewport).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(viewport).toBeVisible();
});

test("full screen opens an in-shadow overlay with unique ids and Esc closes it (I4)", async ({ context }) => {
  const page = await openPolicyLayer(context);

  const outsideBefore = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root");
    return [...document.querySelectorAll("*")].filter((e) => !root?.contains(e)).length;
  });

  await page.locator('[data-testid="ocs-diagram-fullscreen"]').click();
  const overlay = page.locator('[data-testid="ocs-diagram-overlay"]');
  await expect(overlay).toBeVisible();

  const probe = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    const ov = root?.querySelector('[data-testid="ocs-diagram-overlay"]') ?? null;
    const ids = [...(root?.querySelectorAll("[id]") ?? [])].map((e) => e.id);
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const id of ids) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    return {
      inShadow: ov !== null,
      hasMarker: Boolean(ov?.querySelector("marker")),
      dupes,
    };
  });
  expect(probe.inShadow).toBe(true);
  expect(probe.hasMarker).toBe(true);
  expect(probe.dupes).toEqual([]);

  const outsideDuring = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root");
    return [...document.querySelectorAll("*")].filter((e) => !root?.contains(e)).length;
  });
  expect(outsideDuring).toBe(outsideBefore);

  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('[data-testid="ocs-center"]')).toBeVisible();
});

test("switching layers that share a diagram unbinds nodes the new layer does not link (I4)", async ({ context }) => {
  const artifact = sampleArtifact();
  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  const core = artifact.layers.find((l) => l.id === "layer-core");
  if (!policy || !core) throw new Error("fixture missing layers");
  const mermaid = "flowchart TD\n  rate_limiter[Rate limiter] --> store[Store]";
  policy.diagram = { type: "flowchart", title: "flow", mermaid, node_links: { rate_limiter: ["h_5d294a9d3784"] } };
  core.diagram = { type: "flowchart", title: "flow", mermaid, node_links: { store: ["h_e3c6f286966c"] } };

  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-ocs-node="rate_limiter"]')).toHaveCount(1);

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-ocs-node="store"]')).toHaveCount(1);
  // rate_limiter is not linked by layer-core, so it must no longer be bound
  await expect(page.locator('[data-ocs-node="rate_limiter"]')).toHaveCount(0);
  await page.locator('[data-testid="ocs-diagram"] g.node', { hasText: "Rate limiter" }).first().dispatchEvent("click");
  await expect(page.locator('[data-pulse="1"]')).toHaveCount(0);
});

test("Esc closes the focused search before the full-screen diagram (AA39)", async ({ context }) => {
  const page = await openPolicyLayer(context);
  await page.locator('[data-testid="ocs-diagram-fullscreen"]').click();
  await expect(page.locator('[data-testid="ocs-diagram-overlay"]')).toBeVisible();

  await page.keyboard.press("Control+k");
  await expect(page.locator('[data-testid="ocs-search"]')).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator('[data-testid="ocs-search"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="ocs-diagram-overlay"]')).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator('[data-testid="ocs-diagram-overlay"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="ocs-center"]')).toBeVisible();
});

test("full-screen Fit keeps the diagram inside the card on a wide window", async ({ context }) => {
  const page = await openPolicyLayer(context, { width: 1440, height: 900 });
  await page.locator('[data-testid="ocs-diagram-fullscreen"]').click();
  await expect(page.locator('[data-testid="ocs-diagram-overlay"]')).toBeVisible();
  await page.locator('[data-testid="ocs-diagram-overlay"] [data-testid="ocs-diagram-fit"]').click();
  await page.waitForTimeout(150);

  const box = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    const card = root?.querySelector('[data-testid="ocs-diagram-overlay"]') as HTMLElement | null;
    const vp = card?.querySelector(".ocs-diagram-viewport-full") as HTMLElement | null;
    const svg = vp?.querySelector("svg") as SVGSVGElement | null;
    if (!card || !vp || !svg) return null;
    const c = card.getBoundingClientRect();
    const v = vp.getBoundingClientRect();
    return {
      card: { left: c.left, right: c.right },
      vp: { left: v.left, right: v.right, clientWidth: vp.clientWidth },
      svgWidth: svg.getBoundingClientRect().width,
      windowWidth: window.innerWidth,
    };
  });
  expect(box).not.toBeNull();
  if (!box) return;
  expect(box.vp.left).toBeGreaterThanOrEqual(box.card.left - 1);
  expect(box.vp.right).toBeLessThanOrEqual(box.card.right + 1);
  expect(box.svgWidth).toBeLessThanOrEqual(box.vp.clientWidth + 1);
  expect(box.vp.right).toBeLessThanOrEqual(box.windowWidth + 1);
});
