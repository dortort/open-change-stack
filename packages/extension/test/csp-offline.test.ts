import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(packageDir, "dist");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

beforeAll(() => {
  if (!existsSync(join(distDir, "manifest.json"))) {
    execFileSync("pnpm", ["run", "build"], { cwd: packageDir, stdio: "inherit" });
  }
}, 180_000);

describe("I3: built extension contains no remote code", () => {
  it("has the exact manifest CSP and permissions", () => {
    const manifest = JSON.parse(readFileSync(join(distDir, "manifest.json"), "utf8"));
    expect(manifest.content_security_policy.extension_pages).toBe("script-src 'self'; object-src 'self'");
    expect(manifest.permissions).toEqual(["storage"]);
    expect(manifest.host_permissions).toEqual(["https://github.com/*", "https://api.github.com/*"]);
    expect(manifest.optional_host_permissions).toEqual([
      "https://api.openai.com/*",
      "https://api.anthropic.com/*",
      "https://generativelanguage.googleapis.com/*",
      "http://localhost:11434/*",
    ]);
  });

  it("loads no remote script, import or src", () => {
    const files = walk(distDir).filter((f) => /\.(js|mjs|html|css)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const remoteImport = /import\s*\(\s*["'`]https?:\/\//;
    const remoteSrc = /\bsrc\s*=\s*["']https?:\/\//i;
    const remoteScript = /<script[^>]*\bsrc\s*=\s*["']https?:\/\//i;
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(remoteImport.test(text), `remote import in ${file}`).toBe(false);
      expect(remoteSrc.test(text), `remote src in ${file}`).toBe(false);
      expect(remoteScript.test(text), `remote <script> in ${file}`).toBe(false);
    }
  });

  it("references no CDN hosts", () => {
    const cdnHosts = ["cdn.jsdelivr.net", "unpkg.com", "cdnjs.cloudflare.com", "esm.sh", "cdn.skypack.dev", "esm.run"];
    const files = walk(distDir).filter((f) => /\.(js|mjs|html|css)$/.test(f));
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const host of cdnHosts) {
        expect(text.includes(host), `${host} in ${file}`).toBe(false);
      }
    }
  });
});
