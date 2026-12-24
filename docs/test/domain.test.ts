import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const testFile = fileURLToPath(import.meta.url);
const docsDir = resolve(dirname(testFile), "..");
const repoRoot = resolve(docsDir, "..");

const EXPECTED_HOST = "open-change-stack.dortort.dev";
// Built from parts so the literal old origin never appears in this file.
const OLD_ORIGIN = ["dortort", ".com", "/open-change-stack"].join("");

function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot })
    .toString("utf8")
    .split("\0")
    .filter((p) => p !== "");
}

function isUnderDesign(file: string): boolean {
  return file === "docs/design" || file.startsWith("docs/design/");
}

describe("documentation site domain", () => {
  it("no tracked file outside docs/design references the old site origin", () => {
    const offenders: string[] = [];
    for (const file of trackedFiles()) {
      if (isUnderDesign(file)) continue;
      const abs = join(repoRoot, file);
      if (relative(docsDir, abs) === "test/domain.test.ts") continue;
      const text = readFileSync(abs, "utf8");
      if (text.includes(OLD_ORIGIN)) offenders.push(file);
    }
    expect(offenders, `files still reference the old site origin:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("docs/public/CNAME pins the new custom domain on one line", () => {
    const cname = readFileSync(join(docsDir, "public", "CNAME"), "utf8");
    expect(cname.trim()).toBe(EXPECTED_HOST);
    expect(cname.trimEnd().includes("\n")).toBe(false);
  });
});
