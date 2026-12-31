import { LlmOutputSchema, LlmReduceOutputSchema, MapOutputSchema } from "@open-changestack/schema";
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

interface SchemaNode {
  type?: unknown;
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  required?: string[];
  anyOf?: SchemaNode[];
  oneOf?: unknown;
  additionalProperties?: unknown;
}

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

function forEachObjectSchema(node: unknown, fn: (obj: SchemaNode) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) forEachObjectSchema(item, fn);
    return;
  }
  if (node === null || typeof node !== "object") return;
  const obj = node as SchemaNode;
  if (obj.type === "object" || obj.properties !== undefined) fn(obj);
  for (const value of Object.values(obj)) forEachObjectSchema(value, fn);
}

function isNullableUnion(node: unknown): boolean {
  if (node === null || typeof node !== "object") return false;
  const obj = node as SchemaNode;
  const anyOf = obj.anyOf;
  if (Array.isArray(anyOf) && anyOf.some((x) => x.type === "null")) return true;
  const type = obj.type;
  if (Array.isArray(type) && type.includes("null")) return true;
  return false;
}

function countUnionProps(schema: unknown): number {
  let n = 0;
  forEachObjectSchema(schema, (obj) => {
    if (obj.properties === undefined) return;
    for (const v of Object.values(obj.properties)) if (isNullableUnion(v)) n += 1;
  });
  return n;
}

const llm = toProviderSchema(LlmOutputSchema) as unknown as SchemaNode;
const reduce = toProviderSchema(LlmReduceOutputSchema) as unknown as SchemaNode;
const map = toProviderSchema(MapOutputSchema) as unknown as SchemaNode;

describe("toProviderSchema", () => {
  test("strips unsupported keywords", () => {
    const keys = new Set<string>();
    collectKeys(llm, keys);
    for (const stripped of STRIPPED) expect(keys.has(stripped)).toBe(false);
  });

  test.each([
    ["llm", llm],
    ["reduce", reduce],
    ["map", map],
  ])("%s: every object has additionalProperties:false and required = all keys", (_label, schema) => {
    forEachObjectSchema(schema, (obj) => {
      if (obj.properties === undefined) return;
      expect(obj.additionalProperties).toBe(false);
      expect(new Set(obj.required)).toEqual(new Set(Object.keys(obj.properties)));
    });
  });

  test("the new keys are present, required and nullable", () => {
    const overview = llm.properties?.overview;
    for (const key of ["summary", "key_points", "narrative"]) {
      expect(overview?.properties?.[key], key).toBeDefined();
      expect(overview?.required).toContain(key);
      expect(isNullableUnion(overview?.properties?.[key]), key).toBe(true);
    }
    const layer = llm.properties?.layers?.items;
    expect(isNullableUnion(layer?.properties?.depends_on)).toBe(true);
    expect(layer?.required).toContain("depends_on");
    const hunk = layer?.properties?.hunks?.items;
    expect(isNullableUnion(hunk?.properties?.complexity)).toBe(true);
    expect(hunk?.required).toContain("complexity");

    const mapHunk = map.properties?.hunk_summaries?.items;
    expect(isNullableUnion(mapHunk?.properties?.complexity)).toBe(true);
    expect(mapHunk?.required).toContain("complexity");
  });

  test("the reduce layer hunks carry no complexity", () => {
    const hunk = reduce.properties?.layers?.items?.properties?.hunks?.items;
    expect(hunk?.properties?.complexity).toBeUndefined();
    expect(hunk?.required).not.toContain("complexity");
  });

  test("union-typed property counts stay within the provider limit of 16", () => {
    expect(countUnionProps(llm)).toBe(9);
    expect(countUnionProps(reduce)).toBe(8);
    expect(countUnionProps(map)).toBe(2);
    for (const schema of [llm, reduce, map]) expect(countUnionProps(schema)).toBeLessThanOrEqual(16);
  });

  test("no oneOf and no anyOf alongside type or properties in the same object", () => {
    const check = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const item of node) check(item);
        return;
      }
      if (node === null || typeof node !== "object") return;
      const obj = node as SchemaNode;
      expect(obj.oneOf).toBeUndefined();
      if (obj.anyOf !== undefined) {
        expect(obj.type).toBeUndefined();
        expect(obj.properties).toBeUndefined();
      }
      for (const value of Object.values(obj)) check(value);
    };
    for (const schema of [llm, reduce, map]) check(schema);
  });
});
