import { spawn } from "node:child_process";
import { describe, expect, test } from "vitest";
import { resolveExitCode } from "./harness.ts";

describe("action e2e: harness exit-code mapping", () => {
  test("a clean exit keeps its own code", () => {
    expect(resolveExitCode(0, null)).toBe(0);
    expect(resolveExitCode(1, null)).toBe(1);
  });

  test("a signal-killed child reports a non-zero exit code", async () => {
    const exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);
      child.on("error", reject);
      child.on("spawn", () => child.kill("SIGKILL"));
      child.on("close", (code, signal) => resolve(resolveExitCode(code, signal)));
    });
    expect(exitCode).not.toBe(0);
  });
});
