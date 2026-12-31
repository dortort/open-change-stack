import { expect, HEAD_SHA, PR_URL, pageWithArtifact, routeGitHub, sampleArtifact, test } from "./support.ts";

const XSS = '<img src=x onerror="globalThis.__ocsXss=true">';

// a flowchart with every Mermaid attack vector: init directive, click javascript: URL, and <script>/<img onerror> label markup
const MALICIOUS_FLOWCHART = [
  '%%{init: {"theme":"base","securityLevel":"loose"}}%%',
  "flowchart TD",
  '  RS["RedisStore <img src=x onerror=globalThis.__ocsXss=true><script>globalThis.__ocsXss=true</script>"] --> OK[Done]',
  '  click RS "javascript:globalThis.__ocsXss=true" "go"',
].join("\n");

test("c7: malicious artifact content never executes and benign diagram labels survive", async ({ context }) => {
  const artifact = sampleArtifact();
  artifact.overview.headline = `${XSS} headline`;
  const finding = artifact.findings[0];
  if (!finding) throw new Error("fixture missing a finding");
  finding.title = `${XSS} finding`;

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

const MALICIOUS_SEQUENCE = [
  "sequenceDiagram",
  '  participant A as "<img src=x onerror=globalThis.__ocsXss=true>"',
  "  participant B as Limiter",
  "  A->>B: ping",
  "  Note over B: <script>globalThis.__ocsXss=true</script>",
  "  link A: Dashboard @ javascript:globalThis.__ocsXss=true",
  '  links B: {"Docs": "javascript:globalThis.__ocsXss=true"}',
].join("\n");

test("c7: a malicious sequence diagram injects no script, img, handler or javascript: href", async ({ context }) => {
  const artifact = sampleArtifact();
  const policy = artifact.layers.find((l) => l.id === "layer-policy");
  if (!policy) throw new Error("fixture missing layer-policy");
  policy.diagram = { type: "sequence", title: "seq", mermaid: MALICIOUS_SEQUENCE, node_links: {} };

  await routeGitHub(context, { prPageHtml: await pageWithArtifact(artifact) });
  const page = await context.newPage();
  let dialogFired = false;
  page.on("dialog", async (d) => {
    dialogFired = true;
    await d.dismiss();
  });

  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  // require the rendered sequence SVG (the mermaid canvas, not the toolbar icons) so the
  // negative assertions cannot pass vacuously
  const svg = page.locator(".ocs-diagram-canvas svg");
  await svg.waitFor({ state: "attached" });
  await expect(svg).toContainText("Limiter");

  const state = await page.evaluate(() => {
    const root = document.querySelector("#ocs-root")?.shadowRoot;
    const scope = root?.querySelector(".ocs-diagram-canvas svg");
    if (!scope) return null;
    let handlers = 0;
    let jsHref = 0;
    for (const el of scope.querySelectorAll("*")) {
      for (const attr of el.attributes) {
        if (/^on/i.test(attr.name)) handlers++;
        if (/^(href|xlink:href)$/i.test(attr.name) && /javascript:/i.test(attr.value)) jsHref++;
      }
    }
    return {
      imgs: scope.querySelectorAll("img").length,
      scripts: scope.querySelectorAll("script").length,
      handlers,
      jsHref,
      injected: (globalThis as { __ocsXss?: boolean }).__ocsXss === true,
    };
  });
  expect(state).not.toBeNull();
  if (!state) return;
  expect(state.imgs).toBe(0);
  expect(state.scripts).toBe(0);
  expect(state.handlers).toBe(0);
  expect(state.jsHref).toBe(0);
  expect(state.injected).toBe(false);
  expect(dialogFired).toBe(false);
});
