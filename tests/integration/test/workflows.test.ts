import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const examples = join(root, "docs", "examples", "workflows");
const githubWorkflows = join(root, ".github", "workflows");

type Step = { name?: string; uses?: string; with?: Record<string, unknown>; if?: string; run?: string };
type Job = {
  if?: string;
  needs?: string | string[];
  steps?: Step[];
  env?: Record<string, string>;
  permissions?: unknown;
};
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

  test("the job summary offers manual asset repair for any release missing an asset", () => {
    const wf = load(join(githubWorkflows, "release.yml"));
    const summary = (wf.jobs?.release?.steps ?? [])
      .map((s) => (typeof s.run === "string" ? s.run : ""))
      .find((s) => s.includes("GITHUB_STEP_SUMMARY"));
    expect(summary, "a run step writes GITHUB_STEP_SUMMARY").toBeDefined();
    const text = summary as string;
    expect(text).toMatch(/any published release is missing/i);
    expect(text).toMatch(/uploads only what is missing/i);
    expect(text).not.toMatch(/for a tag cut before that workflow landed, run it/i);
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

function jobNameWithRun(wf: Workflow, needle: string): string {
  for (const name of Object.keys(wf.jobs ?? {})) {
    if (jobRunScripts(wf, name).some((s) => s.includes(needle))) return name;
  }
  throw new Error(`no job has a run block containing '${needle}'`);
}

function runBlockContaining(scripts: string[], needle: string): string {
  const script = scripts.find((s) => s.includes(needle));
  if (script === undefined) throw new Error(`no run block contains '${needle}'`);
  return script;
}

function uploadedAssetNames(script: string): Set<string> {
  const names = new Set<string>();
  for (const match of script.matchAll(/(?:packages|release-assets)\/\S+?\.(?:zip|schema\.json)/g)) {
    const token = match[0];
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

  test("the build job checks out the release tag, never main", () => {
    const wf = load(path);
    const build = wf.jobs?.build;
    expect(collapse(build?.env?.TAG ?? "")).toBe(ghExpr("github.event.release.tag_name || inputs.tag"));
    const checkout = (build?.steps ?? []).find((s) => s.uses?.startsWith("actions/checkout"));
    expect(checkout).toBeDefined();
    const ref = collapse(String(checkout?.with?.ref ?? ""));
    expect(ref).toBe(`refs/tags/${ghExpr("env.TAG")}`);
    expect(ref).not.toContain("main");
  });

  test("never uses --clobber and uploads only the assets the release is missing", () => {
    const wf = load(path);
    expect(readFileSync(path, "utf8")).not.toContain("--clobber");
    const uploadJob = jobNameWithRun(wf, "gh release upload");
    const block = runBlockContaining(jobRunScripts(wf, uploadJob), "gh release upload");
    expect(block.indexOf("--json assets")).toBeGreaterThanOrEqual(0);
    expect(block.indexOf("--json assets")).toBeLessThan(block.indexOf("gh release upload"));
    expect(block).toMatch(/grep -Fxq/);
  });

  test("uploads exactly the three assets release.yml uploads, with no drift", () => {
    const releaseAssets = load(path);
    const release = load(join(githubWorkflows, "release.yml"));
    const uploadJob = jobNameWithRun(releaseAssets, "gh release upload");
    const fromReleaseAssets = uploadedAssetNames(
      runBlockContaining(jobRunScripts(releaseAssets, uploadJob), "gh release upload"),
    );
    const createJob = jobNameWithRun(release, "gh release create");
    const fromRelease = uploadedAssetNames(runBlockContaining(jobRunScripts(release, createJob), "gh release create"));
    const expected = new Set([EXTENSION_ASSET, ...SCHEMA_ASSETS]);
    expect(sorted(fromRelease)).toEqual(sorted(expected));
    expect(sorted(fromReleaseAssets)).toEqual(sorted(fromRelease));
  });

  test("splits a read-only build job from a write-only upload job", () => {
    const wf = load(path);
    expect(wf.permissions).toEqual({});
    const build = wf.jobs?.build;
    const upload = wf.jobs?.upload;
    expect(build?.permissions).toEqual({ contents: "read" });
    expect(upload?.permissions).toEqual({ contents: "write" });
    expect(upload?.needs).toBe("build");
  });

  test("the build checkout does not persist credentials for the tag's code", () => {
    const wf = load(path);
    const checkout = (wf.jobs?.build?.steps ?? []).find((s) => s.uses?.startsWith("actions/checkout"));
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  test("the upload job runs no code from the tag", () => {
    const wf = load(path);
    const upload = wf.jobs?.upload;
    const uploadSteps = upload?.steps ?? [];
    expect(uploadSteps.some((s) => s.uses?.startsWith("actions/checkout"))).toBe(false);
    expect(uploadSteps.some((s) => (s.uses ?? "").includes("pnpm"))).toBe(false);
    expect(uploadSteps.some((s) => (s.uses ?? "").includes("setup-node"))).toBe(false);
    const uploadRun = jobRunScripts(wf, "upload").join("\n");
    expect(uploadRun).not.toMatch(/\bpnpm\b/);
    expect(uploadRun).not.toMatch(/\bnode\b/);
  });

  test("fails loudly on a manual run from any ref other than main", () => {
    const wf = load(path);
    const guard = (wf.jobs?.build?.steps ?? [])[0];
    expect(guard?.name).toBe("Require the main branch for a manual run");
    const run = guard?.run ?? "";
    expect(run).toContain("workflow_dispatch");
    expect(run).toContain("refs/heads/main");
    expect(run).toContain("exit 1");
    expect(run).not.toContain(EXPR_OPEN);
    expect(wf.jobs?.upload?.needs).toBe("build");
  });

  test("refuses draft releases before building and again before uploading", () => {
    const wf = load(path);
    const buildScripts = jobRunScripts(wf, "build");
    const draftIdx = buildScripts.findIndex((s) => s.includes("--json isDraft"));
    const installIdx = buildScripts.findIndex((s) => s.includes("pnpm install"));
    expect(draftIdx).toBeGreaterThanOrEqual(0);
    expect(installIdx).toBeGreaterThan(draftIdx);
    const uploadBlock = runBlockContaining(jobRunScripts(wf, "upload"), "gh release upload");
    expect(uploadBlock.indexOf("--json isDraft")).toBeGreaterThanOrEqual(0);
    expect(uploadBlock.indexOf("--json isDraft")).toBeLessThan(uploadBlock.indexOf("gh release upload"));
  });

  test("builds and packages before verifying and uploading the artifact", () => {
    const wf = load(path);
    const buildSteps = wf.jobs?.build?.steps ?? [];
    const at = (pred: (s: Step) => boolean): number => buildSteps.findIndex(pred);
    const clientId = at((s) => (s.run ?? "").includes("VITE_GITHUB_CLIENT_ID"));
    const checkout = at((s) => s.uses?.startsWith("actions/checkout") === true);
    const install = at((s) => (s.run ?? "").includes("pnpm install --frozen-lockfile"));
    const extBuild = at((s) => (s.run ?? "").includes("@open-changestack/extension build"));
    const schemaBuild = at((s) => (s.run ?? "").includes("@open-changestack/schema build"));
    const zip = at((s) => (s.run ?? "").includes("@open-changestack/extension zip"));
    const verify = at((s) => (s.run ?? "").includes("zip manifest version"));
    const artifact = at((s) => s.uses?.startsWith("actions/upload-artifact") === true);
    for (const i of [clientId, checkout, install, extBuild, schemaBuild, zip, verify, artifact]) {
      expect(i).toBeGreaterThanOrEqual(0);
    }
    expect(clientId).toBeLessThan(checkout);
    expect(checkout).toBeLessThan(install);
    expect(install).toBeLessThan(extBuild);
    expect(extBuild).toBeLessThan(schemaBuild);
    expect(schemaBuild).toBeLessThan(zip);
    expect(zip).toBeLessThan(verify);
    expect(verify).toBeLessThan(artifact);
    expect(wf.jobs?.upload?.needs).toBe("build");
  });

  test("validates the tag format and refuses anything other than vX.Y.Z", () => {
    const wf = load(path);
    const scripts = jobRunScripts(wf, "build").join("\n");
    expect(scripts).toContain("v[0-9]+\\.[0-9]+\\.[0-9]+");
    expect(scripts).toContain("exit 1");
  });

  test("names the tag per concurrency group", () => {
    const wf = load(path);
    expect(wf.concurrency?.group ?? "").toContain("github.event.release.tag_name");
    expect(wf.concurrency?.group ?? "").toContain("inputs.tag");
  });

  test("interpolates no workflow expression inside any job's run blocks", () => {
    const wf = load(path);
    for (const name of Object.keys(wf.jobs ?? {})) {
      for (const script of jobRunScripts(wf, name)) {
        expect(script, `run block must not interpolate a workflow expression: ${script}`).not.toContain(EXPR_OPEN);
      }
    }
  });
});
