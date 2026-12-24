import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const actionYmlPath = join(root, "action.yml");

const VALID_BRANDING_COLORS = new Set([
  "white",
  "black",
  "yellow",
  "blue",
  "green",
  "orange",
  "red",
  "purple",
  "gray-dark",
]);

interface ActionMetadata {
  name?: string;
  runs?: { using?: string; main?: string };
  branding?: { icon?: string; color?: string };
}

function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: root })
    .toString("utf8")
    .split("\0")
    .filter((p) => p !== "");
}

function readMetadata(): ActionMetadata {
  return parse(readFileSync(actionYmlPath, "utf8")) as ActionMetadata;
}

function actionRefs(text: string): string[] {
  return [...text.matchAll(/dortort\/open-change-stack(\/[^\s@`)"']+)?@([^\s`)"']+)/g)].map((m) => m[0]);
}

describe("GitHub Marketplace readiness", () => {
  test("a single action metadata file exists at the repository root", () => {
    expect(existsSync(actionYmlPath)).toBe(true);
    const metadata = trackedFiles().filter((p) => /(^|\/)action\.ya?ml$/.test(p));
    expect(metadata).toEqual(["action.yml"]);
  });

  test("runs targets the node24 bundle under packages/action/dist", () => {
    const action = readMetadata();
    expect(action.runs?.using).toBe("node24");
    expect(action.runs?.main ?? "").toMatch(/^packages\/action\/dist\//);
  });

  test("branding has a valid colour and a non-empty icon", () => {
    const action = readMetadata();
    expect((action.branding?.icon ?? "").length).toBeGreaterThan(0);
    expect(VALID_BRANDING_COLORS.has(action.branding?.color ?? "")).toBe(true);
  });

  test("the listing name is Open Change Stack", () => {
    expect(readMetadata().name).toBe("Open Change Stack");
  });

  test("no docs page keeps the old subdirectory action reference", () => {
    const subdirRef = /dortort\/open-change-stack\/[^\s@`)"']+@/g;
    const docsMarkdown = trackedFiles().filter(
      (p) => p.startsWith("docs/") && p.endsWith(".md") && !p.startsWith("docs/design/"),
    );
    const offenders: string[] = [];
    for (const rel of docsMarkdown) {
      const text = readFileSync(join(root, rel), "utf8");
      for (const m of text.matchAll(subdirRef)) offenders.push(`${rel}: ${m[0]}`);
    }
    expect(
      offenders,
      `the action is listed from the repository root, not a subdirectory:\n${offenders.join("\n")}`,
    ).toEqual([]);
  });

  test("every example workflow and README snippet pins dortort/open-change-stack@v1", () => {
    const files = [
      join(root, "README.md"),
      join(root, "docs", "examples", "workflows", "changestack.yml"),
      join(root, "docs", "examples", "workflows", "changestack-forks.yml"),
      join(root, "docs", "examples", "workflows", "changestack-cleanup.yml"),
    ];
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const ref of actionRefs(text)) {
        if (ref !== "dortort/open-change-stack@v1") offenders.push(`${file}: ${ref}`);
      }
    }
    expect(offenders, `every action reference must be dortort/open-change-stack@v1:\n${offenders.join("\n")}`).toEqual(
      [],
    );
  });
});
