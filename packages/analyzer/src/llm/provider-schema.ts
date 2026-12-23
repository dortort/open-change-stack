import { toJSONSchema, type z } from "zod";

const STRIP_KEYS = new Set([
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
]);

function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (value === null || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (STRIP_KEYS.has(key)) continue;
    out[key] = clean(val);
  }
  if (out.type === "object" || (out.properties !== undefined && typeof out.properties === "object")) {
    const props = (out.properties ?? {}) as Record<string, unknown>;
    out.additionalProperties = false;
    out.required = Object.keys(props);
  }
  return out;
}

export function toProviderSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = toJSONSchema(schema, { target: "draft-07", io: "output" });
  return clean(jsonSchema) as Record<string, unknown>;
}
