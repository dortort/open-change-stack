import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import docsConfig from "../.vitepress/config.mts";

const docsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const LIMITED_USE_SENTENCE =
  "The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.";

type NavItem = { text?: string; link?: string };
type Footer = { message?: string; copyright?: string };
const theme = (docsConfig as { themeConfig?: { nav?: NavItem[]; footer?: Footer } }).themeConfig ?? {};

describe("privacy policy page", () => {
  const page = readFileSync(join(docsDir, "privacy.md"), "utf8");

  it("exists and is a non-empty page", () => {
    expect(page.length).toBeGreaterThan(0);
    expect(page).toMatch(/^#\s+Privacy policy/m);
  });

  it("contains the Limited Use sentence verbatim", () => {
    const normalized = page.replace(/\s+/g, " ");
    expect(normalized.includes(LIMITED_USE_SENTENCE)).toBe(true);
  });

  it("states an effective date", () => {
    expect(page).toMatch(/Effective date/i);
  });

  it("is linked from the site navigation", () => {
    const nav = theme.nav ?? [];
    expect(nav.some((item) => item.link === "/privacy")).toBe(true);
  });

  it("is linked from the site footer", () => {
    expect(theme.footer?.message ?? "").toContain("/privacy");
  });
});
