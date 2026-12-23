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

test("T4: an overlapping-suffix node id resolves to its own hunk, not a shorter key", async ({ context }) => {
  const artifact = sampleArtifact();
  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  if (!policy) throw new Error("fixture missing layer-policy");
  policy.hunks = [
    { hunk_id: "h_5d294a9d3784", file: "src/limiter/policy.ts" },
    { hunk_id: "h_e3c6f286966c", file: "src/limiter/store.ts" },
  ];
  policy.diagram = {
    type: "flowchart",
    title: "x",
    mermaid: "flowchart TD\n  a_b[A B] --> prefix-a_b[P]",
    node_links: { a_b: ["h_5d294a9d3784"], "prefix-a_b": ["h_e3c6f286966c"] },
  };

  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();

  await page.locator('[data-testid="ocs-diagram"]').evaluate((root) => {
    const node = Array.from(root.querySelectorAll("g.node")).find((n) => (n.textContent ?? "").trim() === "P");
    node?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  await expect(page.locator('[data-testid="ocs-hunk-h_e3c6f286966c"]')).toHaveAttribute("data-pulse", "1");
  await expect(page.locator('[data-testid="ocs-hunk-h_5d294a9d3784"]')).not.toHaveAttribute("data-pulse", "1");
  await expect(page.locator('[data-ocs-node="prefix-a_b"]')).toHaveCount(1);
});
