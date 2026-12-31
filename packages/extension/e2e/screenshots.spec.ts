import { mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext, Page } from "@playwright/test";
import {
  expect,
  HEAD_SHA,
  PR_URL,
  pageWithArtifact,
  routeGitHub,
  startDeviceFlow,
  test,
  testSupportArtifact,
} from "./support.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SHOT_DIR = join(REPO_ROOT, "docs", "public", "screenshots");
const STORE_DIR = join(REPO_ROOT, "store", "screenshots");
const CAPTURE = process.env.OCS_CAPTURE_SCREENSHOTS === "1";
const STORE = process.env.OCS_STORE_SCREENSHOTS === "1";

const STORE_WIDTH = 1280;
const STORE_HEIGHT = 800;

async function routeV11(context: BrowserContext): Promise<void> {
  const prPageHtml = await pageWithArtifact(testSupportArtifact("sample-v1_1.artifact.json"));
  await routeGitHub(context, { prPageHtml });
}

async function shot(page: Page, selector: string, name: string): Promise<void> {
  if (!CAPTURE) return;
  mkdirSync(SHOT_DIR, { recursive: true });
  const path = join(SHOT_DIR, `${name}.png`);
  await page.locator(selector).screenshot({ path });
  const stat = statSync(path);
  expect(stat.isFile(), `${name}.png should be written`).toBe(true);
  expect(stat.size, `${name}.png should be non-empty`).toBeGreaterThan(0);
}

async function fillViewport(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `#ocs-root{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important}`,
  });
}

async function storeShot(page: Page, name: string): Promise<void> {
  await fillViewport(page);
  const box = await page.locator("#ocs-root").boundingBox();
  expect(box, `${name}: the workspace host should have a box`).not.toBeNull();
  expect(box?.width, `${name}: the workspace should fill the viewport width`).toBe(STORE_WIDTH);
  expect(box?.height, `${name}: the workspace should fill the viewport height`).toBe(STORE_HEIGHT);
  if (!STORE) return;
  mkdirSync(STORE_DIR, { recursive: true });
  const path = join(STORE_DIR, `${name}.png`);
  await page.screenshot({ path, clip: { x: 0, y: 0, width: STORE_WIDTH, height: STORE_HEIGHT } });
  const stat = statSync(path);
  expect(stat.isFile(), `${name}.png should be written`).toBe(true);
  expect(stat.size, `${name}.png should be non-empty`).toBeGreaterThan(0);
}

test("@screenshot workspace, hunks tab, split diff, move banner and search palette", async ({ context }) => {
  await routeV11(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 820 });

  const setMode = async (mode: "light" | "dark"): Promise<void> => {
    await page.evaluate((m) => document.documentElement.setAttribute("data-color-mode", m), mode);
    await page.waitForFunction((m) => document.getElementById("ocs-root")?.getAttribute("data-color-mode") === m, mode);
  };

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview-summary"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview-key-points"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview-key-points"] li').first()).toBeVisible();
  await shot(page, "#ocs-root", "workspace-overview");
  await setMode("dark");
  await expect(page.locator('[data-testid="ocs-overview-key-points"] li').first()).toBeVisible();
  await shot(page, "#ocs-root", "workspace-overview-dark");
  await setMode("light");

  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  // never capture mid-pulse
  await expect(page.locator('[data-pulse="1"]')).toHaveCount(0);
  await shot(page, "#ocs-root", "workspace-layer");
  await setMode("dark");
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await expect(page.locator('[data-pulse="1"]')).toHaveCount(0);
  await shot(page, "#ocs-root", "workspace-layer-dark");
  await setMode("light");

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();
  // capture the move banner in the default Unified view, before switching to Split
  await expect(page.locator('[data-testid="ocs-diff-mode-unified"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-testid="ocs-move-banner"]').first()).toBeVisible();
  await shot(page, "#ocs-root", "move-banner");

  await page.locator('[data-testid="ocs-panel-tab-hunks"]').click();
  await expect(page.locator('[data-testid="ocs-hunk-panel"]')).toBeVisible();
  await shot(page, "#ocs-root", "hunks-tab");

  await page.locator('[data-testid="ocs-diff-mode-split"]').click();
  await expect(page.locator('[data-testid="ocs-diff-mode-split"]')).toHaveAttribute("aria-pressed", "true");
  await shot(page, "#ocs-root", "split-diff");

  await page.keyboard.press("Control+k");
  await expect(page.locator('[data-testid="ocs-search"]')).toBeVisible();
  await page.locator('[data-testid="ocs-search-input"]').fill("store");
  await shot(page, "#ocs-root", "search-palette");
});

test("@screenshot review submit bar", async ({ context, serviceWorker }) => {
  await routeV11(context);
  await serviceWorker.evaluate(() => chrome.storage.local.set({ config: { clientId: "Iv1.shot", scope: "repo" } }));
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await startDeviceFlow(page);
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-testid="ocs-queue-finding-burst"]').click();
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 1");
  await shot(page, "#ocs-root", "review-submit");
});

test("@screenshot popup sign-in", async ({ context, serviceWorker, extensionId }) => {
  await routeV11(context);
  await serviceWorker.evaluate(() => chrome.storage.local.set({ config: { clientId: "Iv1.shot", scope: "repo" } }));
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(page.locator('[data-testid="ocs-signin"]')).toBeVisible();
  await shot(page, "body", "popup-signin");
});

test("@store listing screenshots at 1280x800", async ({ context }) => {
  await routeV11(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: STORE_WIDTH, height: STORE_HEIGHT });

  const setMode = async (mode: "light" | "dark"): Promise<void> => {
    await page.evaluate((m) => document.documentElement.setAttribute("data-color-mode", m), mode);
    await page.waitForFunction((m) => document.getElementById("ocs-root")?.getAttribute("data-color-mode") === m, mode);
  };

  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview-summary"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview-key-points"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview-key-points"] li').first()).toBeVisible();
  await storeShot(page, "02-overview");

  await page.goto(`${PR_URL}#changestack/layer/layer-policy?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-diagram"]')).toBeVisible();
  await expect(page.locator('[data-pulse="1"]')).toHaveCount(0);
  await storeShot(page, "03-layer-diagram");

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeVisible();
  await storeShot(page, "04-findings-submit");

  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await page.reload();
  await expect(page.locator('[data-testid="ocs-layer-title"]')).toBeVisible();
  await expect(page.locator('[data-testid="ocs-search"]')).toHaveCount(0);
  await page.locator('[data-testid="ocs-diff-mode-split"]').click();
  await expect(page.locator('[data-testid="ocs-diff-mode-split"]')).toHaveAttribute("aria-pressed", "true");
  await setMode("dark");
  await storeShot(page, "05-dark-mode");
});
