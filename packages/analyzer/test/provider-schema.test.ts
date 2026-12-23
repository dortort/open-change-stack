import { LlmOutputSchema, MapOutputSchema } from "@open-changestack/schema";
import { describe, expect, test } from "vitest";
import { toProviderSchema } from "../src/llm/provider-schema.ts";

const STRIPPED = [
  "$schema",
  "default",
  "format",
  "pattern",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
];

function collectKeys(node: unknown, acc: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectKeys(item, acc);
    return;
  }
  if (node === null || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    acc.add(key);
    collectKeys(value, acc);
  }
}

function forEachObjectSchema(node: unknown, fn: (obj: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) forEachObjectSchema(item, fn);
    return;
  }
  if (node === null || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if (obj.type === "object" || obj.properties !== undefined) fn(obj);
  for (const value of Object.values(obj)) forEachObjectSchema(value, fn);
}

describe("toProviderSchema", () => {
  test("strips unsupported keywords", () => {
    const schema = toProviderSchema(LlmOutputSchema);
    const keys = new Set<string>();
    collectKeys(schema, keys);
    for (const stripped of STRIPPED) expect(keys.has(stripped)).toBe(false);
  });

  test("every object has additionalProperties:false and required = all keys", () => {
    const schema = toProviderSchema(LlmOutputSchema);
    forEachObjectSchema(schema, (obj) => {
      expect(obj.additionalProperties).toBe(false);
      const props = (obj.properties ?? {}) as Record<string, unknown>;
      expect(new Set(obj.required as string[])).toEqual(new Set(Object.keys(props)));
    });
  });

  test("works for MapOutputSchema too", () => {
    const schema = toProviderSchema(MapOutputSchema) as Record<string, unknown>;
    expect(schema.additionalProperties).toBe(false);
    expect(schema.type).toBe("object");
  });
});
