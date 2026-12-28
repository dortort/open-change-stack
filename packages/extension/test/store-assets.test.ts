import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { buildIfStale } from "../scripts/dist-freshness.ts";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(packageDir, "..", "..");
const storeDir = join(repoRoot, "store");
const listing = readFileSync(join(storeDir, "listing.md"), "utf8");
const manifest = JSON.parse(readFileSync(join(packageDir, "manifest.json"), "utf8")) as {
  description: string;
  permissions: string[];
  host_permissions: string[];
  optional_host_permissions: string[];
  content_scripts: Array<{ matches: string[] }>;
  version: string;
};

function pngInfo(path: string): { width: number; height: number; bitDepth: number; colorType: number } {
  const buf = readFileSync(path);
  const signature = buf.subarray(0, 8).toString("hex");
  expect(signature, `${path} is not a PNG`).toBe("89504e470d0a1a0a");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf.readUInt8(24),
    colorType: buf.readUInt8(25),
  };
}

function pngSize(path: string): { width: number; height: number } {
  const { width, height } = pngInfo(path);
  return { width, height };
}

const screenshotsDir = join(storeDir, "screenshots");
const EXPECTED_SCREENSHOTS = [
  "01-in-github.png",
  "02-overview.png",
  "03-layer-diagram.png",
  "04-findings-submit.png",
  "05-dark-mode.png",
];

describe("store listing assets have the exact Web Store dimensions", () => {
  const otherAssets: Array<{ file: string; width: number; height: number }> = [
    { file: "icon-128.png", width: 128, height: 128 },
    { file: "promo-small-440x280.png", width: 440, height: 280 },
  ];

  for (const { file, width, height } of otherAssets) {
    it(`${file} is exactly ${width}x${height}`, () => {
      expect(pngSize(join(storeDir, file))).toEqual({ width, height });
    });
  }

  it("the screenshots directory holds exactly the five upload files and nothing else", () => {
    const entries = readdirSync(screenshotsDir).sort();
    expect(entries.filter((f) => f.endsWith(".png"))).toEqual(EXPECTED_SCREENSHOTS);
    expect(entries).toEqual(EXPECTED_SCREENSHOTS);
  });

  it("lists the in-context GitHub screenshot first in upload order", () => {
    const pngs = readdirSync(screenshotsDir)
      .filter((f) => f.endsWith(".png"))
      .sort();
    expect(pngs[0]).toBe("01-in-github.png");
  });

  for (const file of EXPECTED_SCREENSHOTS) {
    it(`screenshots/${file} is a 1280x800 24-bit PNG with no alpha`, () => {
      const info = pngInfo(join(screenshotsDir, file));
      expect({ width: info.width, height: info.height }).toEqual({ width: 1280, height: 800 });
      expect(info.bitDepth, `screenshots/${file} must be 8 bits per channel`).toBe(8);
      expect(info.colorType, `screenshots/${file} must be truecolor without alpha (color type 2)`).toBe(2);
    });
  }

  it("the optional marquee, if present, is exactly 1400x560", () => {
    const marquee = join(storeDir, "marquee-1400x560.png");
    if (existsSync(marquee)) expect(pngSize(marquee)).toEqual({ width: 1400, height: 560 });
  });

  it("the packaged 128px icon follows the 96+16 rule by being a 128x128 image", () => {
    expect(pngSize(join(packageDir, "public", "icons", "icon-128.png"))).toEqual({ width: 128, height: 128 });
  });
});

describe("store copy stays within the Web Store character limits", () => {
  it("the listing summary is 132 characters or fewer", () => {
    const m = /\*\*Summary:\*\*\s*(.+)/.exec(listing);
    expect(m, "listing.md must have a **Summary:** line").not.toBeNull();
    const summary = (m?.[1] ?? "").trim();
    expect(summary.length).toBeGreaterThan(0);
    expect(summary.length).toBeLessThanOrEqual(132);
  });

  it("the manifest description is 132 characters or fewer", () => {
    expect(manifest.description.length).toBeGreaterThan(0);
    expect(manifest.description.length).toBeLessThanOrEqual(132);
  });
});

describe("every manifest permission and host entry is justified in the listing", () => {
  const entries = [
    ...manifest.permissions,
    ...manifest.host_permissions,
    ...manifest.optional_host_permissions,
    ...manifest.content_scripts.flatMap((c) => c.matches),
  ];
  const unique = [...new Set(entries)];

  for (const entry of unique) {
    it(`justifies "${entry}"`, () => {
      expect(listing.includes(entry), `listing.md must justify ${entry}`).toBe(true);
    });
  }

  it("names the privacy policy URL", () => {
    expect(listing.includes("https://open-change-stack.dortort.dev/privacy")).toBe(true);
  });
});

describe("the built zip is store-ready", () => {
  let entries: string[] = [];

  beforeAll(() => {
    buildIfStale();
    const workDir = mkdtempSync(join(tmpdir(), "ocs-zip-"));
    execFileSync(process.execPath, [join(packageDir, "scripts", "zip.mjs")], { cwd: workDir, stdio: "pipe" });
    const zipPath = join(workDir, `open-change-stack-extension-v${manifest.version}.zip`);
    entries = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  }, 180_000);

  it("has manifest.json at the zip root", () => {
    expect(entries).toContain("manifest.json");
  });

  it("contains built scripts", () => {
    expect(entries.some((e) => e.endsWith(".js"))).toBe(true);
  });

  it("contains no source maps", () => {
    expect(entries.filter((e) => e.endsWith(".map"))).toEqual([]);
  });

  it("contains no files from the store folder or the listing", () => {
    expect(entries.filter((e) => e.startsWith("store/") || e.includes("listing.md"))).toEqual([]);
  });
});
