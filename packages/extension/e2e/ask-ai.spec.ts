import { expect, HEAD_SHA, PR_URL, routeGitHub, test } from "./support.ts";

const PROVIDER_HOSTS = ["api.openai.com", "api.anthropic.com", "generativelanguage.googleapis.com", "localhost:11434"];

test("popup gates Enable behind the consent checkbox and leaks nothing before a question", async ({
  context,
  extensionId,
  blockedRequests,
}) => {
  const hosts = new Set<string>();
  await routeGitHub(context, { recordHosts: hosts });

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);

  const providerSelect = page.locator('select:has(option[value="ollama"])');
  await expect(providerSelect).toBeVisible();
  await page.locator("#ocs-popup-model").fill("gpt-4");
  await page.locator("#ocs-popup-apikey").fill("sk-test");

  const enable = page.locator('[data-testid="ocs-ai-enable"]');
  const consent = page.locator('[data-testid="ocs-ai-consent"]');
  await expect(page.locator('[data-testid="ocs-ai-disclosure"]')).toContainText("nothing is sent until you ask");

  await expect(enable).toBeDisabled();
  await consent.click();
  await expect(consent).toHaveAttribute("data-state", "checked");
  await expect(enable).toBeEnabled();

  // switching to another hosted provider clears consent and re-disables Enable
  await providerSelect.selectOption("anthropic");
  await expect(consent).toHaveAttribute("data-state", "unchecked");
  await expect(enable).toBeDisabled();

  // Ollama (local) needs no consent: Enable is available immediately
  await providerSelect.selectOption("ollama");
  await expect(consent).toHaveCount(0);
  await expect(enable).toBeEnabled();

  await page.waitForTimeout(500);
  const leaked = [...hosts].filter((h) => PROVIDER_HOSTS.includes(h));
  expect(leaked, `provider origins contacted before any question: ${leaked.join(", ")}`).toEqual([]);
  expect(blockedRequests.map((b) => b.url)).toEqual([]);
});

test("popup reflects a stored config: no consent reads as not enabled", async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  await routeGitHub(context);
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({
      ai: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: false },
    }),
  );

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(page.locator('select:has(option[value="ollama"])')).toBeVisible();

  await expect(page.locator('[data-testid="ocs-ai-consent"]')).toHaveAttribute("data-state", "unchecked");
  await expect(page.locator('[data-testid="ocs-ai-enable"]')).toHaveText("Enable");
  await expect(page.locator('[data-testid="ocs-ai-enable"]')).toBeDisabled();
});

test("popup button follows the service worker: stored consent without the permission still shows Enable", async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  await routeGitHub(context);
  // Consent is stored, but the host permission was never granted. The service
  // worker reports enabled:false, so the popup must show Enable, never Enabled.
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({
      ai: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true },
    }),
  );

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(page.locator('select:has(option[value="ollama"])')).toBeVisible();

  await expect(page.locator('[data-testid="ocs-ai-consent"]')).toHaveAttribute("data-state", "checked");
  await expect(page.locator('[data-testid="ocs-ai-enable"]')).toHaveText("Enable");
});

test("the workspace Ask AI panel names the provider and sends nothing on open", async ({ context, serviceWorker }) => {
  const hosts = new Set<string>();
  await routeGitHub(context, { recordHosts: hosts });
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ ai: { provider: "openai", model: "gpt-4", keys: { openai: "sk-x" }, consented: true } }),
  );

  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();

  await page.keyboard.press("j");
  await page.locator('[data-testid="ocs-askai-open"]').click();

  const panel = page.locator('[data-testid="ocs-askai"]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid="ocs-askai-provider"]')).toHaveText("Sends to OpenAI");
  await expect(page.locator('[data-testid="ocs-askai-send"]')).toBeDisabled();

  await page.locator('[data-testid="ocs-askai-question"]').fill("what does this do?");
  await page.waitForTimeout(500);

  const leaked = [...hosts].filter((h) => PROVIDER_HOSTS.includes(h));
  expect(leaked, `provider origins contacted before asking: ${leaked.join(", ")}`).toEqual([]);
});
