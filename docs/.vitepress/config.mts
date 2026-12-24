import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withMermaid } from "vitepress-plugin-mermaid";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const schemaDir = join(repoRoot, "packages", "schema", "generated");
const genScript = join(repoRoot, "packages", "schema", "scripts", "gen-json-schema.ts");
const PUBLISHED_SCHEMAS = ["changestack-artifact-v1.schema.json"];
const BASE = "/";
const SITE_URL = `https://open-change-stack.dortort.dev${BASE}`;

export default withMermaid({
  base: BASE,
  async buildEnd(siteConfig) {
    execFileSync(process.execPath, [genScript], { stdio: "inherit" });
    mkdirSync(siteConfig.outDir, { recursive: true });
    for (const name of PUBLISHED_SCHEMAS) {
      cpSync(join(schemaDir, name), join(siteConfig.outDir, name));
    }
  },
  lang: "en-US",
  title: "Open Change Stack",
  description: "Zero-hosting layered code review for GitHub pull requests: a GitHub Action and a Chrome extension.",
  srcExclude: ["design/**"],
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ["link", { rel: "icon", href: `${BASE}favicon.ico`, sizes: "32x32" }],
    ["link", { rel: "icon", href: `${BASE}icon.svg`, type: "image/svg+xml" }],
    ["link", { rel: "apple-touch-icon", href: `${BASE}apple-touch-icon.png` }],
    ["link", { rel: "manifest", href: `${BASE}site.webmanifest` }],
    ["meta", { name: "theme-color", content: "#233651" }],
    ["meta", { property: "og:image", content: `${SITE_URL}brand/social-card.png` }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  themeConfig: {
    logo: { light: "/brand/logo-light.svg", dark: "/brand/logo-dark.svg", alt: "Open Change Stack" },
    siteTitle: false,
    search: {
      provider: "local",
    },
    nav: [
      { text: "Guide", link: "/guide/getting-started" },
      { text: "Architecture", link: "/architecture/overview" },
      { text: "Development", link: "/development/contributing" },
      { text: "Privacy", link: "/privacy" },
    ],
    footer: {
      message: 'Open source. <a href="/privacy">Privacy policy</a>.',
    },
    sidebar: {
      "/guide/": [
        {
          text: "Getting started",
          items: [
            { text: "What it is", link: "/guide/getting-started" },
            { text: "Installing the Action", link: "/guide/install-action" },
            { text: "Fork pull request setup", link: "/guide/fork-prs" },
          ],
        },
        {
          text: "Action",
          items: [
            { text: "Inputs and outputs", link: "/guide/action" },
            { text: "Workflows", link: "/guide/workflows" },
            { text: "Stage 0 gate", link: "/guide/stage-0" },
            { text: "Payload storage", link: "/guide/storage" },
          ],
        },
        {
          text: "Extension",
          items: [
            { text: "Install and review", link: "/guide/extension" },
            { text: "Authentication", link: "/guide/authentication" },
            { text: "Ask AI and local models", link: "/guide/ask-ai" },
          ],
        },
        {
          text: "Help",
          items: [
            { text: "Troubleshooting", link: "/guide/troubleshooting" },
            { text: "FAQ", link: "/guide/faq" },
          ],
        },
      ],
      "/architecture/": [
        {
          text: "Architecture",
          items: [
            { text: "System overview", link: "/architecture/overview" },
            { text: "Analysis pipeline", link: "/architecture/pipeline" },
            { text: "Artifact format", link: "/architecture/artifact-schema" },
            { text: "Invariants", link: "/architecture/invariants" },
            { text: "Security model", link: "/architecture/security" },
          ],
        },
      ],
      "/development/": [
        {
          text: "Development",
          items: [
            { text: "Contributing", link: "/development/contributing" },
            { text: "Testing", link: "/development/testing" },
            { text: "Releasing", link: "/development/release" },
            { text: "Logo and brand", link: "/development/brand" },
          ],
        },
      ],
    },
    socialLinks: [{ icon: "github", link: "https://github.com/dortort/open-change-stack" }],
    outline: { level: [2, 3] },
  },
  mermaid: {
    theme: "neutral",
    securityLevel: "strict",
  },
});
