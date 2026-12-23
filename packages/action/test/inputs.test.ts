import { describe, expect, it } from "vitest";
import { InputError, readInputs } from "../src/inputs.ts";

function getter(values: Record<string, string>): (name: string) => string {
  return (name) => values[name] ?? "";
}

describe("readInputs", () => {
  it("applies all documented defaults on empty input", () => {
    const inputs = readInputs(getter({}));
    expect(inputs.llm.provider).toBe("anthropic");
    expect(inputs.llm.model).toBe("claude-sonnet-4-6");
    expect(inputs.llm.apiKey).toBe("");
    expect("baseUrl" in inputs.llm).toBe(false);
    expect(inputs.storageMode).toBe("auto");
    expect(inputs.apiOnly).toBe(false);
    expect(inputs.maxFiles).toBe(250);
    expect(inputs.commentOnSkip).toBe(false);
    expect(inputs.gate).toEqual({
      minChangedLines: 0,
      minFiles: 0,
      minHunks: 0,
      logic: "any",
      alwaysRunPaths: [],
      forceLabel: "changestack:force",
    });
  });

  it("accepts an empty llm-api-key without failing", () => {
    expect(() => readInputs(getter({ "llm-api-key": "" }))).not.toThrow();
    expect(readInputs(getter({ "llm-api-key": "" })).llm.apiKey).toBe("");
  });

  it("omits baseUrl when llm-base-url is empty and includes it otherwise", () => {
    expect("baseUrl" in readInputs(getter({ "llm-base-url": "" })).llm).toBe(false);
    const withBase = readInputs(
      getter({ "llm-provider": "openai-compatible", "llm-base-url": "http://127.0.0.1:9/v1" }),
    );
    expect(withBase.llm.baseUrl).toBe("http://127.0.0.1:9/v1");
  });

  it("rejects a non-URL llm-base-url", () => {
    expect(() => readInputs(getter({ "llm-base-url": "not a url" }))).toThrow(InputError);
  });

  it("rejects an unknown provider and storage mode", () => {
    expect(() => readInputs(getter({ "llm-provider": "mistral" }))).toThrow(InputError);
    expect(() => readInputs(getter({ "storage-mode": "ref" }))).toThrow(InputError);
    expect(() => readInputs(getter({ "min-threshold-logic": "either" }))).toThrow(InputError);
  });

  it("enforces the boolean input rule", () => {
    expect(readInputs(getter({ "api-only": "true" })).apiOnly).toBe(true);
    expect(readInputs(getter({ "api-only": "TRUE" })).apiOnly).toBe(true);
    expect(readInputs(getter({ "api-only": "False" })).apiOnly).toBe(false);
    expect(() => readInputs(getter({ "api-only": "yes" }))).toThrow(InputError);
    expect(() => readInputs(getter({ "comment-on-skip": "1" }))).toThrow(InputError);
  });

  it("requires a positive integer max-files", () => {
    expect(readInputs(getter({ "max-files": "10" })).maxFiles).toBe(10);
    expect(() => readInputs(getter({ "max-files": "0" }))).toThrow(InputError);
    expect(() => readInputs(getter({ "max-files": "abc" }))).toThrow(InputError);
    expect(() => readInputs(getter({ "max-files": "-3" }))).toThrow(InputError);
  });

  it("requires non-negative integers for the thresholds", () => {
    const inputs = readInputs(getter({ "min-changed-lines": "40", "min-files": "2", "min-hunks": "0" }));
    expect(inputs.gate.minChangedLines).toBe(40);
    expect(inputs.gate.minFiles).toBe(2);
    expect(() => readInputs(getter({ "min-hunks": "1.5" }))).toThrow(InputError);
    expect(() => readInputs(getter({ "min-files": "-1" }))).toThrow(InputError);
  });

  it("splits always-run-paths on newlines, trims, and drops blanks", () => {
    const inputs = readInputs(getter({ "always-run-paths": "  src/auth/**  \n\n db/migrations/** \n" }));
    expect(inputs.gate.alwaysRunPaths).toEqual(["src/auth/**", "db/migrations/**"]);
  });

  it("trims the force label and falls back to the default when blank", () => {
    expect(readInputs(getter({ "force-label": "  ship  " })).gate.forceLabel).toBe("ship");
    expect(readInputs(getter({ "force-label": "   " })).gate.forceLabel).toBe("changestack:force");
  });

  it("falls back to the default model when llm-model is empty", () => {
    expect(readInputs(getter({ "llm-model": "" })).llm.model).toBe("claude-sonnet-4-6");
    expect(readInputs(getter({ "llm-model": "gpt-x" })).llm.model).toBe("gpt-x");
  });
});
