import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const extensionDir = join(repoRoot, "packages", "extension");
const brandKit = join(repoRoot, "brand", "kit");
const storeDir = join(repoRoot, "store");
const publicIcons = join(extensionDir, "public", "icons");

const require = createRequire(join(extensionDir, "package.json"));
const { chromium } = require("@playwright/test");

const INK = "#233651";
const PAPER = "#faf9f5";

function dataUri(path, mime) {
  return `data:${mime};base64,${readFileSync(path).toString("base64")}`;
}

function readSvg(name) {
  return readFileSync(join(brandKit, "svg", name), "utf8");
}

async function render(browser, { width, height, html, omitBackground }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8"><style>
      *{margin:0;padding:0;box-sizing:border-box}
      html,body{width:${width}px;height:${height}px;overflow:hidden}
    </style></head><body>${html}</body></html>`,
    { waitUntil: "networkidle" },
  );
  const buf = await page.screenshot({
    clip: { x: 0, y: 0, width, height },
    omitBackground: Boolean(omitBackground),
  });
  await page.close();
  return buf;
}

async function main() {
  mkdirSync(storeDir, { recursive: true });
  const browser = await chromium.launch();

  // Store icon: the branded tile as 96x96 artwork with 16px transparent padding -> 128x128.
  const tile = dataUri(join(brandKit, "png", "mark-1024-on-bg.png"), "image/png");
  const iconHtml = `<div style="width:128px;height:128px;display:flex;align-items:center;justify-content:center;background:transparent">
      <img src="${tile}" style="width:96px;height:96px;display:block;border-radius:18px" alt="">
    </div>`;
  const icon = await render(browser, { width: 128, height: 128, html: iconHtml, omitBackground: true });
  writeFileSync(join(storeDir, "icon-128.png"), icon);
  mkdirSync(publicIcons, { recursive: true });
  writeFileSync(join(publicIcons, "icon-128.png"), icon);

  // Promotional tiles: the reversed lockup centered on the brand ink colour.
  const lockup = readSvg("logo-reversed.svg");
  const promoHtml = (logoWidth, tag) => `<div style="width:100%;height:100%;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:${tag}px;background:${INK}">
      <div style="width:${logoWidth}px;color:${PAPER}">${lockup}</div>
      <div style="color:${PAPER};opacity:.82;font:500 ${tag}px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;letter-spacing:.2px">
        Layered code review inside GitHub pull requests
      </div>
    </div>`;

  const promo = await render(browser, { width: 440, height: 280, html: promoHtml(300, 15) });
  writeFileSync(join(storeDir, "promo-small-440x280.png"), promo);

  const marquee = await render(browser, { width: 1400, height: 560, html: promoHtml(760, 30) });
  writeFileSync(join(storeDir, "marquee-1400x560.png"), marquee);

  await browser.close();
  process.stdout.write("wrote store/icon-128.png, store/promo-small-440x280.png, store/marquee-1400x560.png\n");
  process.stdout.write("wrote packages/extension/public/icons/icon-128.png\n");
}

main().catch((err) => {
  process.stderr.write(`${err?.stack ?? err}\n`);
  process.exit(1);
});
