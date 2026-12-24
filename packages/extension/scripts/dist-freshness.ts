import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distManifest = join(packageDir, "dist", "manifest.json");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

export function newestMtime(paths: string[]): number {
  let newest = 0;
  for (const p of paths) {
    if (!existsSync(p)) continue;
    const files = statSync(p).isDirectory() ? walk(p) : [p];
    for (const f of files) newest = Math.max(newest, statSync(f).mtimeMs);
  }
  return newest;
}

export function distSources(): string[] {
  const workspaceDir = resolve(packageDir, "..", "..");
  const schemaDir = join(workspaceDir, "packages", "schema");
  return [
    join(packageDir, "src"),
    join(packageDir, "public"),
    join(packageDir, "manifest.json"),
    join(packageDir, "vite.config.ts"),
    join(packageDir, "package.json"),
    join(schemaDir, "src"),
    join(schemaDir, "package.json"),
    join(workspaceDir, "pnpm-lock.yaml"),
  ];
}

export function isDistStale(): boolean {
  return !existsSync(distManifest) || newestMtime(distSources()) > statSync(distManifest).mtimeMs;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Serialize concurrent callers (vitest runs test files in parallel, and more than
// one depends on a fresh dist) so two `vite build` runs never race on the same dist.
export function buildIfStale(): void {
  if (!isDistStale()) return;
  const lockDir = join(tmpdir(), "ocs-extension-dist-build.lock");
  let acquired = false;
  for (let i = 0; i < 600 && !acquired; i++) {
    try {
      mkdirSync(lockDir);
      acquired = true;
    } catch {
      if (!isDistStale()) return;
      sleepSync(500);
    }
  }
  try {
    if (isDistStale()) execFileSync("pnpm", ["run", "build"], { cwd: packageDir, stdio: "inherit" });
  } finally {
    if (acquired) rmSync(lockDir, { recursive: true, force: true });
  }
}
