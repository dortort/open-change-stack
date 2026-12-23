import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readEventContext } from "../src/event.ts";
import { InputError } from "../src/inputs.ts";

const tmp = mkdtempSync(join(tmpdir(), "ocs-event-"));
const created: string[] = [];

function writeEvent(payload: unknown): string {
  const path = join(tmp, `event-${created.length}.json`);
  writeFileSync(path, JSON.stringify(payload));
  created.push(path);
  return path;
}

function baseEnv(payload: unknown, overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_EVENT_PATH: writeEvent(payload),
    GITHUB_REPOSITORY: "acme/gateway",
    ...overrides,
  };
}

const samplePr = {
  action: "synchronize",
  pull_request: {
    number: 42,
    head: { sha: "head123", repo: { full_name: "acme/gateway" } },
    base: { sha: "base456" },
  },
};

describe("readEventContext", () => {
  it("parses a pull_request event", () => {
    const ctx = readEventContext(baseEnv(samplePr));
    expect(ctx).toEqual({
      eventName: "pull_request",
      action: "synchronize",
      owner: "acme",
      repo: "gateway",
      prNumber: 42,
      headSha: "head123",
      baseSha: "base456",
      headRepoFullName: "acme/gateway",
    });
  });

  it("supports pull_request_target", () => {
    const ctx = readEventContext(baseEnv(samplePr, { GITHUB_EVENT_NAME: "pull_request_target" }));
    expect(ctx.eventName).toBe("pull_request_target");
  });

  it("treats a deleted head repo as an empty full name", () => {
    const payload = {
      action: "closed",
      pull_request: { number: 7, head: { sha: "h", repo: null }, base: { sha: "b" } },
    };
    const ctx = readEventContext(baseEnv(payload));
    expect(ctx.headRepoFullName).toBe("");
    expect(ctx.action).toBe("closed");
  });

  it("rejects an unsupported event name", () => {
    expect(() => readEventContext(baseEnv(samplePr, { GITHUB_EVENT_NAME: "push" }))).toThrow(InputError);
  });

  it("rejects a missing event path", () => {
    expect(() => readEventContext({ GITHUB_EVENT_NAME: "pull_request", GITHUB_REPOSITORY: "a/b" })).toThrow(InputError);
  });

  it("rejects a payload without a pull request", () => {
    expect(() => readEventContext(baseEnv({ action: "opened" }))).toThrow(InputError);
  });

  it("rejects a malformed GITHUB_REPOSITORY", () => {
    expect(() => readEventContext(baseEnv(samplePr, { GITHUB_REPOSITORY: "noslash" }))).toThrow(InputError);
  });
});
