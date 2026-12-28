import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const examples = join(root, "docs", "examples", "workflows");
const githubWorkflows = join(root, ".github", "workflows");

type Step = { uses?: string; with?: Record<string, unknown>; if?: string; run?: string };
type Job = { if?: string; steps?: Step[]; env?: Record<string, string>; permissions?: unknown };
interface Workflow {
  on?: unknown;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  permissions?: Record<string, string>;
  jobs?: Record<string, Job>;
}

function load(file: string): Workflow {
  return parse(readFileSync(file, "utf8")) as Workflow;
}

function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function on(wf: Workflow): Record<string, unknown> {
  const value = (wf.on ?? (wf as Record<string, unknown>)[String(true)]) as Record<string, unknown>;
  return value;
}

function steps(wf: Workflow, job: string): Step[] {
  return wf.jobs?.[job]?.steps ?? [];
}

const DOLLAR = "$";
const EXPR_OPEN = `${DOLLAR}{{`;

function ghExpr(inner: string): string {
  return `${DOLLAR}{{ ${inner} }}`;
}

const SAME_REPO_IF = collapse(
  "github.event.pull_request.head.repo.full_name == github.repository && (github.event.action != 'labeled' || github.event.label.name == 'changestack:force')",
);
const FORK_IF = collapse(
  "github.event.pull_request.head.repo.full_name != github.repository && github.event.label.name == 'changestack:run'",
);
const CLOSED_REF = collapse(ghExpr("github.event.action == 'closed' && github.event.repository.default_branch || ''"));

function concurrencyGroup(prefix: string, forceLabel: string): string {
  const prNumber = ghExpr("github.event.pull_request.number");
  const labelKey = ghExpr(
    `github.event.action == 'labeled' && github.event.label.name != '${forceLabel}' && github.run_id || 'analysis'`,
  );
  return `${prefix}-${prNumber}-${labelKey}`;
}

describe("example consumer workflows (7.3)", () => {
  test("changestack.yml", () => {
    const wf = load(join(examples, "changestack.yml"));
    const pr = on(wf).pull_request as { types: string[] };
    expect(Object.keys(on(wf))).toEqual(["pull_request"]);
    expect(pr.types).toEqual(["opened", "synchronize", "reopened", "labeled", "closed"]);
    expect(collapse(wf.jobs?.analyze?.if ?? "")).toBe(SAME_REPO_IF);
    expect(wf.concurrency?.group).toBe(concurrencyGroup("changestack", "changestack:force"));
    expect(wf.concurrency?.["cancel-in-progress"]).toBe(true);

    const checkout = steps(wf, "analyze").find((s) => s.uses?.startsWith("actions/checkout"));
    expect(checkout).toBeDefined();
    expect(collapse(checkout?.if ?? "")).toBe("github.event.action != 'closed'");
    expect(checkout?.with?.["fetch-depth"]).toBe(0);

    const action = steps(wf, "analyze").find((s) => s.uses?.includes("open-change-stack"));
    expect(action?.uses).toBe("dortort/open-change-stack@v1");
  });

  test("changestack-forks.yml", () => {
    const wf = load(join(examples, "changestack-forks.yml"));
    expect(Object.keys(on(wf))).toEqual(["pull_request_target"]);
    expect((on(wf).pull_request_target as { types: string[] }).types).toEqual(["labeled"]);
    expect(collapse(wf.jobs?.["analyze-fork"]?.if ?? "")).toBe(FORK_IF);
    expect(wf.concurrency?.group).toBe(concurrencyGroup("changestack-fork", "changestack:run"));
    expect(wf.concurrency?.["cancel-in-progress"]).toBe(true);

    const all = steps(wf, "analyze-fork");
    expect(all.some((s) => s.uses?.startsWith("actions/checkout"))).toBe(false);
    const action = all.find((s) => s.uses?.includes("open-change-stack"));
    expect(action?.uses).toBe("dortort/open-change-stack@v1");
    expect(action?.with?.["api-only"]).toBe("true");
    expect(action?.with?.["force-label"]).toBe("changestack:run");
  });

  test("changestack-cleanup.yml", () => {
    const wf = load(join(examples, "changestack-cleanup.yml"));
    expect(Object.keys(on(wf))).toEqual(["pull_request_target"]);
    expect((on(wf).pull_request_target as { types: string[] }).types).toEqual(["closed"]);
    const all = steps(wf, "cleanup");
    expect(all.some((s) => s.uses?.startsWith("actions/checkout"))).toBe(false);
    const action = all.find((s) => s.uses?.includes("open-change-stack"));
    expect(action?.with?.["api-only"]).toBe("true");
  });
});

describe("repository workflows (7.2)", () => {
  test("changestack-dogfood.yml", () => {
    const wf = load(join(githubWorkflows, "changestack-dogfood.yml"));
    expect(collapse(wf.jobs?.analyze?.if ?? "")).toBe(SAME_REPO_IF);
    expect(wf.concurrency?.group).toBe(concurrencyGroup("changestack", "changestack:force"));
    expect(wf.concurrency?.["cancel-in-progress"]).toBe(true);
    const all = steps(wf, "analyze");
    const action = all.find((s) => s.uses === "./");
    expect(action).toBeDefined();
    const checkout = all.find((s) => s.uses?.startsWith("actions/checkout"));
    expect(collapse(String(checkout?.with?.ref ?? ""))).toBe(CLOSED_REF);
  });

  test("ci.yml", () => {
    const wf = load(join(githubWorkflows, "ci.yml"));
    expect(wf.jobs?.ci).toBeDefined();
    expect(collapse(wf.jobs?.ci?.if ?? "")).toBe(ghExpr("always()"));
    expect(wf.concurrency?.["cancel-in-progress"]).toBe(true);
  });

  test("release.yml parses and is dispatch-only on main", () => {
    const wf = load(join(githubWorkflows, "release.yml"));
    expect(Object.keys(on(wf))).toEqual(["workflow_dispatch"]);
    expect(collapse(wf.jobs?.release?.if ?? "")).toBe("github.ref == 'refs/heads/main'");
  });

  test("release.yml has no workflow expression inside any run: block", () => {
    const wf = load(join(githubWorkflows, "release.yml"));
    const runScripts: string[] = [];
    for (const job of Object.values(wf.jobs ?? {})) {
      for (const step of job.steps ?? []) {
        if (typeof step.run === "string") runScripts.push(step.run);
      }
    }
    expect(runScripts.length).toBeGreaterThan(0);
    for (const script of runScripts) {
      expect(script, `run block must not interpolate a workflow expression: ${script}`).not.toContain(EXPR_OPEN);
    }
  });

  test("release.yml installs the Playwright browser before running test:e2e", () => {
    const wf = load(join(githubWorkflows, "release.yml"));
    const runScripts = (wf.jobs?.release?.steps ?? []).map((s) => (typeof s.run === "string" ? s.run : ""));
    const installIdx = runScripts.findIndex((s) => s.includes("playwright install --with-deps chromium"));
    const e2eIdx = runScripts.findIndex((s) => s.includes("pnpm test:e2e"));
    expect(installIdx).toBeGreaterThanOrEqual(0);
    expect(e2eIdx).toBeGreaterThanOrEqual(0);
    expect(installIdx).toBeLessThan(e2eIdx);
  });
});

const SCHEMA_GLOB = "packages/schema/generated/*.schema.json";
const SCHEMA_ASSETS = ["changestack-artifact-v1.schema.json", "llm-output-v1.schema.json"];
const EXTENSION_ASSET = "open-change-stack-extension-vX.zip";

function jobRunScripts(wf: Workflow, job: string): string[] {
  return steps(wf, job)
    .map((s) => (typeof s.run === "string" ? s.run : ""))
    .filter((s) => s !== "");
}

function ghCommandScript(scripts: string[], command: string): string {
  const script = scripts.find((s) => s.includes(command));
  if (script === undefined) throw new Error(`no run block invokes '${command}'`);
  return script.slice(script.indexOf(command));
}

function uploadedAssetNames(ghScript: string): Set<string> {
  const names = new Set<string>();
  for (const match of ghScript.matchAll(/packages\/\S+?\.(?:zip|schema\.json)/g)) {
    const token = match[0].replace(/^["']|["']$/g, "");
    if (token === SCHEMA_GLOB) {
      for (const asset of SCHEMA_ASSETS) names.add(asset);
      continue;
    }
    const base = token.slice(token.lastIndexOf("/") + 1);
    names.add(base.replace(/v\$\{VERSION\}|v[0-9]+\.[0-9]+\.[0-9]+/g, "vX"));
  }
  return names;
}

function sorted(set: Set<string>): string[] {
  return [...set].sort();
}

function firstJobName(wf: Workflow): string {
  const name = Object.keys(wf.jobs ?? {})[0];
  if (name === undefined) throw new Error("workflow has no jobs");
  return name;
}

function firstJob(wf: Workflow): Job {
  const job = Object.values(wf.jobs ?? {})[0];
  if (job === undefined) throw new Error("workflow has no jobs");
  return job;
}

describe("release assets workflow (7.2)", () => {
  const path = join(githubWorkflows, "release-assets.yml");

  test("the workflow exists", () => {
    expect(existsSync(path)).toBe(true);
  });

  test("triggers on release published and on workflow_dispatch with a tag input", () => {
    const wf = load(path);
    const triggers = on(wf);
    expect(Object.keys(triggers).sort()).toEqual(["release", "workflow_dispatch"]);
    expect((triggers.release as { types: string[] }).types).toEqual(["published"]);
    const dispatch = triggers.workflow_dispatch as {
      inputs?: Record<string, { required?: boolean; type?: string }>;
    };
    expect(dispatch.inputs?.tag).toBeDefined();
    expect(dispatch.inputs?.tag?.required).toBe(true);
    expect(dispatch.inputs?.tag?.type).toBe("string");
  });

  test("checks out the release tag, never main", () => {
    const wf = load(path);
    const job = firstJob(wf);
    expect(collapse(job.env?.TAG ?? "")).toBe(ghExpr("github.event.release.tag_name || inputs.tag"));
    const checkout = (job.steps ?? []).find((s) => s.uses?.startsWith("actions/checkout"));
    expect(checkout).toBeDefined();
    const ref = collapse(String(checkout?.with?.ref ?? ""));
    expect(ref).toBe(`refs/tags/${ghExpr("env.TAG")}`);
    expect(ref).not.toContain("main");
  });

  test("uploads the assets with --clobber so a re-run replaces existing ones", () => {
    const wf = load(path);
    const upload = ghCommandScript(jobRunScripts(wf, firstJobName(wf)), "gh release upload");
    expect(upload).toContain("--clobber");
  });

  test("uploads exactly the three assets release.yml uploads, with no drift", () => {
    const releaseAssets = load(path);
    const release = load(join(githubWorkflows, "release.yml"));
    const fromReleaseAssets = uploadedAssetNames(
      ghCommandScript(jobRunScripts(releaseAssets, firstJobName(releaseAssets)), "gh release upload"),
    );
    const fromRelease = uploadedAssetNames(ghCommandScript(jobRunScripts(release, "release"), "gh release create"));
    const expected = new Set([EXTENSION_ASSET, ...SCHEMA_ASSETS]);
    expect(sorted(fromRelease)).toEqual(sorted(expected));
    expect(sorted(fromReleaseAssets)).toEqual(sorted(fromRelease));
  });

  test("grants contents: write and nothing broader", () => {
    const wf = load(path);
    expect(wf.permissions).toEqual({ contents: "write" });
    const job = firstJob(wf);
    expect(job.permissions === undefined || job.permissions === null).toBe(true);
  });

  test("validates the tag format and refuses anything other than vX.Y.Z", () => {
    const wf = load(path);
    const scripts = jobRunScripts(wf, firstJobName(wf)).join("\n");
    expect(scripts).toContain("v[0-9]+\\.[0-9]+\\.[0-9]+");
    expect(scripts).toContain("exit 1");
  });

  test("names the tag per concurrency group", () => {
    const wf = load(path);
    expect(wf.concurrency?.group ?? "").toContain("github.event.release.tag_name");
    expect(wf.concurrency?.group ?? "").toContain("inputs.tag");
  });

  test("interpolates no workflow expression inside any run block", () => {
    const wf = load(path);
    for (const script of jobRunScripts(wf, firstJobName(wf))) {
      expect(script, `run block must not interpolate a workflow expression: ${script}`).not.toContain(EXPR_OPEN);
    }
  });
});
