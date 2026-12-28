import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { buildIfStale } from "../scripts/dist-freshness.ts";

const PNG_SIGNATURE = "89504e470d0a1a0a";

interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

function decodePng(buf: Buffer, label: string): PngHeader {
  if (buf.subarray(0, 8).toString("hex") !== PNG_SIGNATURE) throw new Error(`${label}: not a PNG`);
  const types: string[] = [];
  const idat: Buffer[] = [];
  let header: PngHeader | null = null;
  let off = 8;
  while (off < buf.length) {
    if (off + 8 > buf.length) throw new Error(`${label}: truncated chunk header at offset ${off}`);
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const dataEnd = off + 8 + len;
    if (dataEnd + 4 > buf.length) throw new Error(`${label}: truncated ${type} chunk`);
    const body = buf.subarray(off + 4, dataEnd);
    if (crc32(body) >>> 0 !== buf.readUInt32BE(dataEnd)) throw new Error(`${label}: CRC mismatch in ${type} chunk`);
    const data = buf.subarray(off + 8, dataEnd);
    types.push(type);
    if (type === "IHDR") {
      if (len !== 13) throw new Error(`${label}: IHDR length ${len} is not 13`);
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data.readUInt8(8),
        colorType: data.readUInt8(9),
        interlace: data.readUInt8(12),
      };
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    }
    off = dataEnd + 4;
  }
  if (types[0] !== "IHDR") throw new Error(`${label}: first chunk is ${types[0] ?? "(none)"}, expected IHDR`);
  if (types.at(-1) !== "IEND") throw new Error(`${label}: last chunk is ${types.at(-1) ?? "(none)"}, expected IEND`);
  if (!header) throw new Error(`${label}: missing IHDR`);
  if (header.bitDepth !== 8) throw new Error(`${label}: bit depth ${header.bitDepth} is not 8`);
  if (header.colorType !== 2)
    throw new Error(`${label}: color type ${header.colorType} is not 2 (truecolor, no alpha)`);
  if (header.interlace !== 0) throw new Error(`${label}: interlace method ${header.interlace} is not 0`);
  if (idat.length === 0) throw new Error(`${label}: no IDAT chunk`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = 1 + header.width * 3;
  if (raw.length !== header.height * stride) {
    throw new Error(`${label}: IDAT inflated to ${raw.length} bytes, expected ${header.height * stride}`);
  }
  for (let y = 0; y < header.height; y++) {
    const filter = raw[y * stride];
    if (filter === undefined || filter > 4)
      throw new Error(`${label}: scanline ${y} filter byte ${filter} is not 0..4`);
  }
  return header;
}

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
    it(`screenshots/${file} decodes fully as a 1280x800 24-bit PNG with no alpha`, () => {
      const info = decodePng(readFileSync(join(screenshotsDir, file)), `screenshots/${file}`);
      expect({ width: info.width, height: info.height }).toEqual({ width: 1280, height: 800 });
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

describe("the full PNG decoder accepts valid screenshots and rejects malformed ones", () => {
  const rawScanlines = (width: number, height: number): Buffer => {
    const stride = 1 + width * 3;
    const raw = Buffer.alloc(height * stride);
    for (let y = 0; y < height; y++) {
      raw[y * stride] = y % 5;
      for (let x = 0; x < width * 3; x++) raw[y * stride + 1 + x] = (x * 7 + y * 13) & 0xff;
    }
    return raw;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0, 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = (width: number, height: number): Buffer => {
    const d = Buffer.alloc(13);
    d.writeUInt32BE(width, 0);
    d.writeUInt32BE(height, 4);
    d.writeUInt8(8, 8);
    d.writeUInt8(2, 9);
    d.writeUInt8(0, 10);
    d.writeUInt8(0, 11);
    d.writeUInt8(0, 12);
    return d;
  };
  const signature = Buffer.from(PNG_SIGNATURE, "hex");
  const makePng = (width: number, height: number, raw: Buffer): Buffer =>
    Buffer.concat([
      signature,
      chunk("IHDR", ihdr(width, height)),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]);

  it("accepts a valid tiny RGB PNG", () => {
    const png = makePng(2, 2, rawScanlines(2, 2));
    expect(decodePng(png, "valid")).toMatchObject({ width: 2, height: 2, bitDepth: 8, colorType: 2, interlace: 0 });
  });

  it("rejects a file truncated after IHDR", () => {
    const png = Buffer.concat([signature, chunk("IHDR", ihdr(2, 2))]);
    expect(() => decodePng(png, "truncated")).toThrow(/expected IEND/);
  });

  it("rejects a chunk with a corrupted CRC", () => {
    const png = makePng(2, 2, rawScanlines(2, 2));
    png.writeUInt8(png.readUInt8(16) ^ 0xff, 16);
    expect(() => decodePng(png, "bad-crc")).toThrow(/CRC mismatch/);
  });

  it("rejects IDAT that inflates to the wrong length", () => {
    const png = makePng(2, 2, rawScanlines(2, 1));
    expect(() => decodePng(png, "short-idat")).toThrow(/inflated to/);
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
