import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distManifest = join(packageDir, "dist", "manifest.json");
const LOCK_DIR = join(packageDir, "node_modules", ".cache", "ocs-dist-build.lock");
const OWNER_FILE = "owner.json";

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

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readOwner(lockDir: string): { pid?: number; startedAt?: number } | null {
  try {
    return JSON.parse(readFileSync(join(lockDir, OWNER_FILE), "utf8"));
  } catch {
    return null;
  }
}

export interface LockOptions {
  lockDir: string;
  pid?: number;
  now?: () => number;
  isAlive?: (pid: number) => boolean;
  sleep?: (ms: number) => void;
  staleMs?: number;
  graceMs?: number;
  pollMs?: number;
  maxWaitMs?: number;
}

export function acquireLock(opts: LockOptions): boolean {
  const { lockDir } = opts;
  const pid = opts.pid ?? process.pid;
  const now = opts.now ?? Date.now;
  const isAlive = opts.isAlive ?? pidAlive;
  const sleep = opts.sleep ?? sleepSync;
  const staleMs = opts.staleMs ?? 10 * 60_000;
  const graceMs = opts.graceMs ?? 2_000;
  const pollMs = opts.pollMs ?? 500;
  const maxWaitMs = opts.maxWaitMs ?? 5 * 60_000;

  mkdirSync(dirname(lockDir), { recursive: true });
  const ownerPath = join(lockDir, OWNER_FILE);

  const tryCreate = (): boolean => {
    try {
      mkdirSync(lockDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw err;
    }
    writeFileSync(ownerPath, JSON.stringify({ pid, startedAt: now() }));
    return true;
  };

  const abandoned = (): boolean => {
    const info = readOwner(lockDir);
    if (!info) {
      let mtime = 0;
      try {
        mtime = statSync(lockDir).mtimeMs;
      } catch {
        return true;
      }
      return now() - mtime > graceMs;
    }
    if (typeof info.pid === "number" && !isAlive(info.pid)) return true;
    return typeof info.startedAt === "number" && now() - info.startedAt > staleMs;
  };

  const deadline = now() + maxWaitMs;
  for (;;) {
    if (tryCreate()) return true;
    if (abandoned()) {
      rmSync(lockDir, { recursive: true, force: true });
      if (tryCreate()) return true;
    }
    if (now() >= deadline) return false;
    sleep(pollMs);
  }
}

export function releaseLock(lockDir: string, pid: number = process.pid): void {
  const info = readOwner(lockDir);
  if (info?.pid === pid) rmSync(lockDir, { recursive: true, force: true });
}

export function buildIfStale(): void {
  if (!isDistStale()) return;
  const owned = acquireLock({ lockDir: LOCK_DIR });
  try {
    if (isDistStale()) execFileSync("pnpm", ["run", "build"], { cwd: packageDir, stdio: "inherit" });
  } finally {
    if (owned) releaseLock(LOCK_DIR);
  }
}
