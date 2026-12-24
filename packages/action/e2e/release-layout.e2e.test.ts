import { existsSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  ACTION_YML,
  bundleSources,
  DIST_ENTRY,
  distFreshness,
  ensureFreshDist,
  newestMtimeMs,
  readRunsMain,
} from "./harness.ts";

const WORKSPACE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("action e2e: release layout", () => {
  test("the e2e harness runs the bundle the root action.yml declares", () => {
    const declared = resolve(WORKSPACE_DIR, readRunsMain());
    expect(DIST_ENTRY).toBe(declared);
    expect(relative(WORKSPACE_DIR, DIST_ENTRY).replace(/\\/g, "/")).toMatch(/^packages\/action\/dist\//);
  });

  test("a build produces the file runs.main names at the root action.yml path", () => {
    expect(existsSync(ACTION_YML)).toBe(true);
    ensureFreshDist();
    expect(existsSync(DIST_ENTRY), `runs.main must exist after a build: ${DIST_ENTRY}`).toBe(true);
    expect(distFreshness(statSync(DIST_ENTRY).mtimeMs, newestMtimeMs(bundleSources()))).toBe("fresh");
  }, 300_000);
});
