import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

const XSS = '<img src=x onerror="globalThis.__ocsXss=true">';

// a flowchart carrying every Mermaid attack vector: an init directive, a click directive with a
// javascript: URL, and a node label with <script>/<img onerror> markup — plus a benign label
const MALICIOUS_FLOWCHART = [
  '%%{init: {"theme":"base","securityLevel":"loose"}}%%',
  "flowchart TD",
  '  RS["RedisStore <img src=x onerror=globalThis.__ocsXss=true><script>globalThis.__ocsXss=true</script>"] --> OK[Done]',
  '  click RS "javascript:globalThis.__ocsXss=true" "go"',
].join("\n");

test("c7: malicious artifact content never executes and benign diagram labels survive", async ({ context }) => {
  const artifact = sampleArtifact();
  artifact.overview.headline = `${XSS} headline`;
  artifact.findings[0].title = `${XSS} finding`;

  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  const core = artifact.layers.find((l) => l.id === "layer-core");
  const generated = artifact.layers.find((l) => l.id === "layer-generated");
  if (!policy || !core || !generated) throw new Error("fixture layers missing");

  policy.title = `${XSS} policy`;
  policy.diagram = { type: "flowchart", title: "flow", mermaid: MALICIOUS_FLOWCHART, node_links: {} };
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

  // benign labels survive across flowchart, state and ER diagrams
  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-diagram"]')).toContainText("RedisStore");

  // the malicious diagram's rendered SVG carries no script, no javascript: href and no on* handler
  const diag = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    const svg = root?.querySelector(".ocs-diagram");
    if (!svg) return { html: "", scripts: -1, handlers: -1 };
    let handlers = 0;
    for (const el of svg.querySelectorAll("*")) {
      for (const attr of el.attributes) if (/^on/i.test(attr.name)) handlers++;
    }
    return { html: svg.innerHTML, scripts: svg.querySelectorAll("script").length, handlers };
  });
  expect(diag.scripts).toBe(0);
  expect(diag.handlers).toBe(0);
  expect(diag.html.toLowerCase()).not.toContain("javascript:");
  expect(diag.html.toLowerCase()).not.toContain("<script");

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toContainText("ActiveState");

  await page.goto(`${PR_URL}#changestack/layer/layer-generated?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toContainText("CUSTOMERX");

  // the malicious title renders as literal text, not markup: the "<img" is text and no img exists
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toContainText("<img");
  const shadowState = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    return {
      imgs: root ? root.querySelectorAll("img").length : -1,
      scripts: root ? root.querySelectorAll("script").length : -1,
      injected: (globalThis as { __ocsXss?: boolean }).__ocsXss === true,
    };
  });
  expect(shadowState.imgs).toBe(0);
  expect(shadowState.scripts).toBe(0);
  expect(shadowState.injected).toBe(false);
  expect(dialogFired).toBe(false);
});
