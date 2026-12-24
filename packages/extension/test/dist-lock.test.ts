import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acquireLock, releaseLock } from "../scripts/dist-freshness.ts";

let base: string;
let lockDir: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ocs-lock-"));
  lockDir = join(base, "lock");
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function seed(owner: { pid?: number; startedAt?: number }): void {
  mkdirSync(lockDir, { recursive: true });
  writeFileSync(join(lockDir, "owner.json"), JSON.stringify(owner));
}

function ownerPid(): number | undefined {
  return JSON.parse(readFileSync(join(lockDir, "owner.json"), "utf8")).pid;
}

const noSleep = (): void => {
  throw new Error("acquireLock should not have waited");
};

describe("dist build lock recovery", () => {
  it("recovers a lock left by a dead pid without waiting", () => {
    seed({ pid: 999999, startedAt: Date.now() });
    const owned = acquireLock({ lockDir, pid: 4242, isAlive: () => false, sleep: noSleep });
    expect(owned).toBe(true);
    expect(ownerPid()).toBe(4242);
  });

  it("does not steal a lock held by a live pid", () => {
    seed({ pid: 1234, startedAt: Date.now() });
    const owned = acquireLock({ lockDir, pid: 4242, isAlive: (p) => p === 1234, sleep: noSleep, maxWaitMs: 0 });
    expect(owned).toBe(false);
    expect(ownerPid()).toBe(1234);
  });

  it("recovers a lock older than the age bound even if its owner is alive", () => {
    seed({ pid: 1234, startedAt: Date.now() - 20 * 60_000 });
    const owned = acquireLock({ lockDir, pid: 4242, isAlive: () => true, sleep: noSleep, staleMs: 10 * 60_000 });
    expect(owned).toBe(true);
    expect(ownerPid()).toBe(4242);
  });

  it("removes the lock on release by its owner", () => {
    const owned = acquireLock({ lockDir, pid: 4242, isAlive: () => true, sleep: noSleep });
    expect(owned).toBe(true);
    expect(existsSync(lockDir)).toBe(true);
    releaseLock(lockDir, 4242);
    expect(existsSync(lockDir)).toBe(false);
  });

  it("does not release a lock owned by someone else", () => {
    seed({ pid: 1234, startedAt: Date.now() });
    releaseLock(lockDir, 4242);
    expect(existsSync(lockDir)).toBe(true);
    expect(ownerPid()).toBe(1234);
  });
});
