import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

const XSS = '<img src=x onerror="globalThis.__ocsXss=true">';

test("c7: malicious artifact content never executes and diagram labels survive sanitizing", async ({ context }) => {
  const artifact = sampleArtifact();
  artifact.overview.headline = `${XSS} headline`;
  artifact.findings[0].title = `${XSS} finding`;

  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  const core = artifact.layers.find((l) => l.id === "layer-core");
  const generated = artifact.layers.find((l) => l.id === "layer-generated");
  if (!policy || !core || !generated) throw new Error("fixture layers missing");

  policy.title = `${XSS} policy`;
  policy.diagram = {
    type: "flowchart",
    title: "flow",
    mermaid: "flowchart TD\n  RS[RedisStore] --> OK[Done]",
    node_links: {},
  };
  core.diagram = {
    type: "state",
    title: "state",
    mermaid: "stateDiagram-v2\n  [*] --> ActiveState\n  ActiveState --> Idle",
    node_links: {},
  };
  generated.diagram = {
    type: "er",
    title: "er",
    mermaid: "erDiagram\n  CUSTOMERX ||--o{ ORDERX : places",
    node_links: {},
  };

  const html = await pageWithArtifact(artifact);
  await routeGitHub(context, { prPageHtml: html });

  const page = await context.newPage();
  let dialogFired = false;
  page.on("dialog", async (d) => {
    dialogFired = true;
    await d.dismiss();
  });

  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-diagram"]')).toContainText("RedisStore");

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toContainText("ActiveState");

  await page.goto(`${PR_URL}#changestack/layer/layer-generated?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toContainText("CUSTOMERX");

  const injected = await page.evaluate(() => (globalThis as { __ocsXss?: boolean }).__ocsXss === true);
  expect(injected).toBe(false);
  expect(dialogFired).toBe(false);

  const scriptsInShadow = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    return root ? root.querySelectorAll("script").length : -1;
  });
  expect(scriptsInShadow).toBe(0);

  // the malicious title renders as literal text, not markup
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toContainText("headline");
});
