import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import docsConfig from "../.vitepress/config.mts";

const testFile = fileURLToPath(import.meta.url);
const docsDir = resolve(dirname(testFile), "..");
const repoRoot = resolve(docsDir, "..");

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "generated",
  "grammars",
  "cache",
  ".omc",
  "test-results",
  "playwright-report",
]);

function walk(dir: string, keep: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...walk(join(dir, entry.name), keep));
    } else if (entry.isFile() && keep(join(dir, entry.name))) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function isUnderDesign(path: string): boolean {
  const rel = relative(docsDir, path);
  return rel === "design" || rel.startsWith(`design${"/"}`);
}

function publishedPages(): string[] {
  return walk(docsDir, (p) => p.endsWith(".md"))
    .filter((p) => !isUnderDesign(p))
    .filter((p) => !relative(docsDir, p).startsWith(".vitepress"))
    .sort();
}

function routeFor(page: string): string {
  const rel = relative(docsDir, page).replace(/\\/g, "/").replace(/\.md$/, "");
  if (rel === "index") return "/";
  if (rel.endsWith("/index")) return `/${rel.slice(0, -"index".length)}`;
  return `/${rel}`;
}

function stripFrontmatter(text: string): string {
  if (!text.startsWith("---\n")) return text;
  const end = text.indexOf("\n---", 4);
  if (end === -1) return text;
  const after = text.indexOf("\n", end + 1);
  return after === -1 ? "" : text.slice(after + 1);
}

function stripFences(text: string): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      kept.push("");
      continue;
    }
    kept.push(inFence ? "" : line);
  }
  return kept.join("\n");
}

// Matches the slugify used by VitePress (@mdit-vue/shared).
function slugify(str: string): string {
  return str
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .toLowerCase();
}

function headingSlugs(body: string): Set<string> {
  const slugs = new Set<string>();
  for (const line of body.split("\n")) {
    const m = /^#{1,6}\s+(.*?)\s*$/.exec(line);
    if (!m) continue;
    const raw = m[1] ?? "";
    const custom = /\{#([\w-]+)\}\s*$/.exec(raw);
    if (custom?.[1]) {
      slugs.add(custom[1]);
    } else {
      slugs.add(slugify(raw));
    }
  }
  return slugs;
}

interface Page {
  file: string;
  route: string;
  raw: string;
  body: string;
  slugs: Set<string>;
}

const pages: Page[] = publishedPages().map((file) => {
  const raw = readFileSync(file, "utf8");
  const body = stripFences(stripFrontmatter(raw));
  return { file, route: routeFor(file), raw, body, slugs: headingSlugs(body) };
});

const routeToSlugs = new Map<string, Set<string>>(pages.map((p) => [p.route, p.slugs]));

function extractLinks(page: Page): string[] {
  const targets: string[] = [];
  const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const m of page.body.matchAll(linkRe)) {
    if (m[1]) targets.push(m[1]);
  }
  // Home-page hero / sidebar style `link:` entries in frontmatter.
  for (const m of page.raw.matchAll(/^\s*link:\s*(\/\S+)\s*$/gm)) {
    if (m[1]) targets.push(m[1]);
  }
  return targets;
}

function fileExists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

describe("documentation site markdown", () => {
  it("finds the expected pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(20);
    expect(routeToSlugs.has("/")).toBe(true);
  });

  it("has no double-brace expression outside a ::: v-pre container", () => {
    const offenders: string[] = [];
    for (const page of pages) {
      let inVpre = false;
      page.body.split("\n").forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("::: v-pre")) inVpre = true;
        else if (trimmed === ":::") inVpre = false;
        if (!inVpre && line.includes("{{")) {
          offenders.push(`${relative(repoRoot, page.file)}:${index + 1}`);
        }
      });
    }
    expect(offenders, `double braces must be wrapped in ::: v-pre:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("has no broken internal links", () => {
    const broken: string[] = [];
    for (const page of pages) {
      for (const target of extractLinks(page)) {
        if (/^(https?:|mailto:|tel:)/.test(target)) continue;
        const [pathPart = "", frag] = target.split("#");
        let targetRoute = page.route;
        if (pathPart !== "") {
          const ext = /\.[a-z0-9]+$/i.exec(pathPart)?.[0] ?? "";
          if (ext && ext !== ".md") {
            const asset = join(docsDir, "public", pathPart.replace(/^\//, ""));
            if (!fileExists(asset)) broken.push(`${relative(repoRoot, page.file)} -> ${target} (missing asset)`);
            continue;
          }
          let resolved: string;
          if (pathPart.startsWith("/")) {
            const clean = pathPart.endsWith("/") ? `${pathPart}index` : pathPart;
            resolved = join(docsDir, `${clean}.md`);
            targetRoute = pathPart.endsWith("/") ? pathPart : pathPart;
          } else {
            resolved = resolve(dirname(page.file), `${pathPart.replace(/\.md$/, "")}.md`);
            targetRoute = routeFor(resolved);
          }
          if (!fileExists(resolved)) {
            broken.push(`${relative(repoRoot, page.file)} -> ${target} (missing page)`);
            continue;
          }
        }
        if (frag) {
          const slugs = routeToSlugs.get(targetRoute);
          if (!slugs?.has(frag)) {
            broken.push(`${relative(repoRoot, page.file)} -> ${target} (missing anchor #${frag})`);
          }
        }
      }
    }
    expect(broken, `broken internal links:\n${broken.join("\n")}`).toEqual([]);
  });

  it("has no unfinished-marker text", () => {
    const markers = [/\bTODO\b/, /\bFIXME\b/, /\bTBD\b/, /coming soon/i];
    const offenders: string[] = [];
    for (const page of pages) {
      page.raw.split("\n").forEach((line, index) => {
        if (markers.some((re) => re.test(line))) {
          offenders.push(`${relative(repoRoot, page.file)}:${index + 1}`);
        }
      });
    }
    expect(offenders, `unfinished markers:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("never presents a branch or commit as a working action ref", () => {
    const offenders: string[] = [];
    for (const page of pages) {
      for (const m of page.raw.matchAll(/open-change-stack(?:\/packages\/action)?@([^\s`)"'/]+)/g)) {
        if (m[1] !== "v1") offenders.push(`${relative(repoRoot, page.file)}: @${m[1]}`);
      }
    }
    expect(offenders, `only @v1 is a documented action ref:\n${offenders.join("\n")}`).toEqual([]);
  });
});

describe("quoted UI and error strings match the source", () => {
  function readSource(dir: string): string {
    return walk(dir, (p) => /\.(ts|tsx)$/.test(p))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
  }
  const source = [
    readSource(join(repoRoot, "packages", "extension", "src")),
    readSource(join(repoRoot, "packages", "action", "src")),
  ].join("\n");

  const cases: Array<{ page: string; quote: string }> = [
    { page: join("guide", "ask-ai.md"), quote: "Enable this provider in the extension popup first." },
    { page: join("guide", "ask-ai.md"), quote: "Save provider" },
    {
      page: join("guide", "troubleshooting.md"),
      quote: "Configure a provider and key in the extension popup to use Ask AI.",
    },
    { page: join("guide", "troubleshooting.md"), quote: "This diff cannot be mapped safely" },
    {
      page: join("guide", "troubleshooting.md"),
      quote: "GitHub refused to render this pull request's diff (HTTP 406, too large)",
    },
    {
      page: join("guide", "troubleshooting.md"),
      quote: "No OAuth client id is configured. Set one in the extension popup or use a token.",
    },
    { page: join("guide", "troubleshooting.md"), quote: "Device Flow is not enabled on this OAuth App." },
    {
      page: join("guide", "troubleshooting.md"),
      quote: "The device code expired before you authorized it. Start again.",
    },
    { page: join("guide", "troubleshooting.md"), quote: "Enable this provider in the extension popup first." },
    { page: join("guide", "extension.md"), quote: "Split view needs a wider window" },
    { page: join("guide", "extension.md"), quote: "Context unavailable" },
    { page: join("guide", "extension.md"), quote: "Fit to width" },
    { page: join("guide", "extension.md"), quote: "Open full screen" },
  ];

  for (const { page, quote } of cases) {
    it(`${page} quotes "${quote}" verbatim from the source`, () => {
      const pageText = readFileSync(join(docsDir, page), "utf8");
      expect(pageText.includes(quote), `${page} should quote: ${quote}`).toBe(true);
      expect(source.includes(quote), `extension/action source should contain: ${quote}`).toBe(true);
    });
  }
});

describe("published artifact JSON Schema", () => {
  const schemaName = "changestack-artifact-v1.schema.json";
  const base = (docsConfig as { base?: string }).base ?? "/";
  const buildEnd = (docsConfig as { buildEnd?: (c: { outDir: string }) => Promise<void> }).buildEnd;
  const generatedDir = join(repoRoot, "packages", "schema", "generated");
  const generatedFile = join(generatedDir, schemaName);
  const genScript = join(repoRoot, "packages", "schema", "scripts", "gen-json-schema.ts");

  it("regenerates and publishes a fresh schema, never a stale generated file", async () => {
    expect(buildEnd, "config.mts must define a buildEnd hook").toBeTypeOf("function");
    const sentinel = "GENERATED_BY_TEST_STALE_SENTINEL";
    const outDir = mkdtempSync(join(tmpdir(), "ocs-docs-schema-"));
    try {
      mkdirSync(generatedDir, { recursive: true });
      writeFileSync(generatedFile, JSON.stringify({ stale: sentinel }));
      await buildEnd?.({ outDir });
      const published = join(outDir, schemaName);
      expect(fileExists(published)).toBe(true);
      const publishedText = readFileSync(published, "utf8");
      expect(publishedText).not.toContain(sentinel);
      expect(publishedText).toBe(readFileSync(generatedFile, "utf8"));
      const schema = JSON.parse(publishedText);
      expect(schema.$schema).toBeTruthy();
      expect(schema.properties?.schema_version).toBeTruthy();
    } finally {
      execFileSync(process.execPath, [genScript], { stdio: "pipe" });
    }
  });

  it("is linked from the artifact-format page at its published path", () => {
    const page = readFileSync(join(docsDir, "architecture", "artifact-schema.md"), "utf8");
    expect(page.includes(`${base}${schemaName}`)).toBe(true);
  });
});

describe("README quick start", () => {
  function yamlBlocks(markdown: string): string[] {
    const blocks: string[] = [];
    const lines = markdown.split("\n");
    let buf: string[] | null = null;
    for (const line of lines) {
      if (buf === null) {
        if (/^```ya?ml\s*$/.test(line)) buf = [];
        continue;
      }
      if (/^```\s*$/.test(line)) {
        blocks.push(buf.join("\n"));
        buf = null;
        continue;
      }
      buf.push(line);
    }
    return blocks;
  }

  it("shows the changestack.yml example verbatim", () => {
    const example = readFileSync(join(repoRoot, "docs", "examples", "workflows", "changestack.yml"), "utf8").trimEnd();
    const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
    const blocks = yamlBlocks(readme).map((b) => b.trimEnd());
    expect(blocks, "the README quick-start YAML must match docs/examples/workflows/changestack.yml exactly").toContain(
      example,
    );
  });
});

describe("closed pull request retention is described accurately", () => {
  const storage = readFileSync(join(docsDir, "guide", "storage.md"), "utf8");
  const start = storage.indexOf("## Retention");
  const end = storage.indexOf("## What is stored", start);
  const retention = storage.slice(start, end);

  const publisher = readFileSync(join(repoRoot, "packages", "action", "src", "publisher.ts"), "utf8");
  const pipeline = readFileSync(join(repoRoot, "packages", "action", "src", "pipeline.ts"), "utf8");

  it("matches the code: cleanup deletes refs only and never touches the comment", () => {
    const cleanup = publisher.slice(publisher.indexOf("export async function cleanupRefs"));
    const cleanupBody = cleanup.slice(0, cleanup.indexOf("\n}"));
    expect(cleanupBody).toContain("deleteRef");
    expect(cleanupBody).not.toMatch(/comment/i);
    const closed = pipeline.slice(pipeline.indexOf('event.action === "closed"'));
    const closedBody = closed.slice(0, closed.indexOf("return {"));
    expect(closedBody).toContain("cleanupRefs");
    expect(closedBody).not.toMatch(/publishSkip|deleteComment|deleteIssueComment|removeComment|upsertComment/);
  });

  it("no longer claims the extension shows nothing for a closed pull request", () => {
    expect(retention).not.toMatch(/shows nothing for that closed pull request/i);
    expect(retention).not.toMatch(/the pointer in the sticky comment no longer resolves/i);
  });

  it("describes what each tier shows after cleanup", () => {
    expect(retention).toContain("deletes only those refs");
    expect(retention).toContain("does not edit or remove the sticky comment");
    expect(retention).toContain("Inline payload");
    expect(retention).toContain("Git ref");
    expect(retention).toMatch(/opens the full workspace for the closed pull request/);
    expect(retention).toMatch(/Retry control/);
  });
});

describe("route-bound payload discovery is documented (AA45)", () => {
  const extension = readFileSync(join(docsDir, "guide", "extension.md"), "utf8");
  const security = readFileSync(join(docsDir, "architecture", "security.md"), "utf8");
  const content = readFileSync(join(repoRoot, "packages", "extension", "src", "content", "index.ts"), "utf8");
  const loader = readFileSync(join(repoRoot, "packages", "extension", "src", "content", "loader.ts"), "utf8");

  it("the code skips the DOM read for a controller that does not trust it", () => {
    expect(content).toContain("findEnvelope(this.coords, { skipDom: !this.trustDom })");
    expect(loader).toContain("if (!opts.skipDom)");
  });

  it("the extension guide binds the DOM step to the first page load", () => {
    expect(extension).toMatch(/first page load/i);
    expect(extension).toMatch(/soft navigation/i);
  });

  it("the security model's payload trust section notes the route binding", () => {
    const start = security.indexOf("Payload trust");
    expect(start).toBeGreaterThanOrEqual(0);
    const section = security.slice(start);
    expect(section).toMatch(/soft navigation/i);
  });
});

describe("the v1 tag is described as moving, not as Marketplace state (AA59)", () => {
  const install = readFileSync(join(docsDir, "guide", "install-action.md"), "utf8");
  const started = readFileSync(join(docsDir, "guide", "getting-started.md"), "utf8");

  it("both pages call @v1 a moving tag and offer a fixed release-tag pin", () => {
    for (const page of [install, started]) {
      expect(page).toMatch(/moving tag/i);
      expect(page).toContain("`v1.1.0`");
    }
  });

  it("neither page says @v1 resolves to a release published on the Marketplace", () => {
    for (const page of [install, started]) {
      expect(page).not.toMatch(/resolves to the latest v1 release,? published on the \[GitHub Marketplace\]/i);
    }
  });
});

describe("from-source checkout pins a commit", () => {
  const install = readFileSync(join(docsDir, "guide", "install-action.md"), "utf8");

  it("the source-build checkout sets ref to a full commit SHA", () => {
    const start = install.indexOf("## Using the Action from source");
    const section = install.slice(start);
    expect(section).toMatch(/repository: dortort\/open-change-stack\n\s+ref: [0-9a-f]{40}\n/);
    expect(section).toMatch(/full 40-character SHA/i);
  });
});

describe("extension install documents the missing-zip fallback (AA64)", () => {
  const extension = readFileSync(join(docsDir, "guide", "extension.md"), "utf8");
  const start = extension.indexOf("## Loading the extension");
  const end = extension.indexOf("## The Change Stack tab", start);
  const section = extension.slice(start, end);

  it("points to the Releases page and source build when the latest release lacks the zip", () => {
    expect(section).toContain("[Releases page](https://github.com/dortort/open-change-stack/releases)");
    expect(section).toMatch(/does not list it yet/i);
    expect(section).toMatch(/build (it )?from source/i);
  });
});

describe("Pages build checks out full history for lastUpdated", () => {
  const workflow = readFileSync(join(repoRoot, ".github", "workflows", "pages.yml"), "utf8");

  it("uses fetch-depth: 0 on the build checkout when VitePress lastUpdated is on", () => {
    expect((docsConfig as { lastUpdated?: boolean }).lastUpdated).toBe(true);
    expect(workflow).toMatch(/actions\/checkout@v\d+\n\s+with:\n\s+fetch-depth:\s*0/);
  });
});

describe("commercial product name", () => {
  // Built from two parts so the literal name never appears in this test.
  const needle = ["Code", "Rabbit"].join("").toLowerCase();

  function trackedFiles(): string[] {
    return execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot })
      .toString("utf8")
      .split("\0")
      .filter((p) => p !== "");
  }

  function countIn(path: string): number {
    const text = readFileSync(path, "utf8").toLowerCase();
    return text.split(needle).length - 1;
  }

  it("appears exactly twice across tracked files, once in the README and once on the home page", () => {
    const hits: Array<{ file: string; count: number }> = [];
    let total = 0;
    for (const file of trackedFiles()) {
      const count = countIn(join(repoRoot, file));
      if (count > 0) hits.push({ file, count });
      total += count;
    }
    const readme = hits.find((h) => h.file === "README.md");
    const home = hits.find((h) => h.file === "docs/index.md");
    expect(total, `name found in:\n${hits.map((h) => `${h.file} (${h.count})`).join("\n")}`).toBe(2);
    expect(readme?.count).toBe(1);
    expect(home?.count).toBe(1);
  });
});
