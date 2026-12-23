import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

test("T4: a diagram node whose id contains an underscore scrolls its linked hunk", async ({ context }) => {
  const artifact = sampleArtifact();
  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  if (!policy) throw new Error("fixture missing layer-policy");
  policy.diagram = {
    type: "flowchart",
    title: "Request admission",
    mermaid: "flowchart TD\n  rate_limiter[Rate limiter] --> store[Store]",
    node_links: { rate_limiter: ["h_5d294a9d3784"] },
  };

  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);

  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  const node = page.locator('[data-ocs-node="rate_limiter"]');
  await expect(node).toHaveCount(1);

  await node.dispatchEvent("click");
  const hunk = page.locator('[data-testid="ocs-hunk-h_5d294a9d3784"]');
  await expect(hunk).toHaveAttribute("data-pulse", "1");
});
