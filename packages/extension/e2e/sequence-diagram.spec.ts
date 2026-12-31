import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

function seqArtifact(aliased: boolean): { artifact: ChangeStackArtifactV1; actorId: string } {
  const artifact = sampleArtifact();
  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  if (!policy) throw new Error("fixture missing layer-policy");
  const actorId = aliased ? "L" : "Limiter";
  const decl = aliased ? "participant L as Limiter" : "participant Limiter";
  policy.diagram = {
    type: "sequence",
    title: "Request admission",
    mermaid: [
      "sequenceDiagram",
      "  participant Client",
      `  ${decl}`,
      `  Client->>${actorId}: check limit`,
      "  alt within budget",
      `    ${actorId}-->>Client: allow`,
      "  else over budget",
      `    ${actorId}-->>Client: reject`,
      "  end",
    ].join("\n"),
    node_links: { [actorId]: ["h_5d294a9d3784"] },
  };
  return { artifact, actorId };
}

async function openSeq(context: import("@playwright/test").BrowserContext, aliased: boolean) {
  const { artifact, actorId } = seqArtifact(aliased);
  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  return { page, actorId };
}

test("clicking an aliased participant pulses its linked hunk", async ({ context }) => {
  const { page, actorId } = await openSeq(context, true);
  const node = page.locator(`[data-ocs-node="${actorId}"]`).first();
  await expect(node).toHaveCount(1);
  await node.dispatchEvent("click");
  await expect(page.locator('[data-testid="ocs-hunk-h_5d294a9d3784"]')).toHaveAttribute("data-pulse", "1");
});

test("clicking an unaliased participant pulses its linked hunk", async ({ context }) => {
  const { page, actorId } = await openSeq(context, false);
  const node = page.locator(`[data-ocs-node="${actorId}"]`).first();
  await expect(node).toHaveCount(1);
  await node.dispatchEvent("click");
  await expect(page.locator('[data-testid="ocs-hunk-h_5d294a9d3784"]')).toHaveAttribute("data-pulse", "1");
});

test("actor boxes have a non-default fill in dark mode", async ({ context }) => {
  const { page } = await openSeq(context, true);
  await page.evaluate(() => document.documentElement.setAttribute("data-color-mode", "dark"));
  await page.waitForFunction(() => document.getElementById("ocs-root")?.getAttribute("data-color-mode") === "dark");
  const fill = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    const rect = root?.querySelector(".ocs-diagram rect.actor") as SVGElement | null;
    return rect ? getComputedStyle(rect).fill : null;
  });
  expect(fill).not.toBeNull();
  expect(fill).not.toBe("rgb(0, 0, 0)");
  expect(fill).not.toBe("none");
  expect(fill).not.toBe("rgba(0, 0, 0, 0)");
});
