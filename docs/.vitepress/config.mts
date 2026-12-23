import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withMermaid } from "vitepress-plugin-mermaid";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const schemaDir = join(repoRoot, "packages", "schema", "generated");
const genScript = join(repoRoot, "packages", "schema", "scripts", "gen-json-schema.ts");
const PUBLISHED_SCHEMAS = ["changestack-artifact-v1.schema.json"];

export default withMermaid({
  base: "/open-change-stack/",
  async buildEnd(siteConfig) {
    if (PUBLISHED_SCHEMAS.some((name) => !existsSync(join(schemaDir, name)))) {
      execFileSync(process.execPath, [genScript], { stdio: "inherit" });
    }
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
  themeConfig: {
    search: {
      provider: "local",
    },
    nav: [
      { text: "Guide", link: "/guide/getting-started" },
      { text: "Architecture", link: "/architecture/overview" },
      { text: "Development", link: "/development/contributing" },
    ],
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
