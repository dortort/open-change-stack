import type { LlmConfig } from "@open-changestack/schema";
import { LlmOutputSchema, LlmReduceOutputSchema, MapOutputSchema } from "@open-changestack/schema";
import { createFakeLlm } from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { toProviderSchema } from "../src/llm/provider-schema.ts";
import { createProvider, type LlmRequest, LlmTransportError } from "../src/llm/providers.ts";
import { AnalyzerError } from "../src/types.ts";

const REQ: LlmRequest = {
  system: "sys",
  user: "usr",
  schemaName: "llm_output",
  jsonSchema: { type: "object" },
  maxOutputTokens: 16_000,
};

function asObj(v: unknown): Record<string, unknown> {
  return v as Record<string, unknown>;
}

describe("provider request shapes", () => {
  test("openai posts to chat/completions with bearer auth and max_completion_tokens", async () => {
    const fake = createFakeLlm({ responses: ["{}"] });
    const cfg: LlmConfig = { provider: "openai", model: "gpt", apiKey: "sk-test" };
    await createProvider(cfg, fake.fetch).complete(REQ);
    const req = fake.requests[0];
    expect(req?.path).toBe("/v1/chat/completions");
    expect(req?.headers.authorization).toBe("Bearer sk-test");
    const body = asObj(req?.body);
    expect(body.max_completion_tokens).toBe(16_000);
    expect(body.max_tokens).toBeUndefined();
    const rf = asObj(asObj(body.response_format).json_schema);
    expect(rf.strict).toBe(true);
    expect(rf.name).toBe("llm_output");
    expect(Array.isArray(body.messages)).toBe(true);
  });

  test("openai-compatible uses baseUrl and max_tokens", async () => {
    const fake = createFakeLlm({ responses: ["{}"] });
    const cfg: LlmConfig = { provider: "openai-compatible", model: "m", apiKey: "k", baseUrl: "http://host.test/v1/" };
    await createProvider(cfg, fake.fetch).complete(REQ);
    const req = fake.requests[0];
    expect(req?.path).toBe("/v1/chat/completions");
    const body = asObj(req?.body);
    expect(body.max_tokens).toBe(16_000);
    expect(body.max_completion_tokens).toBeUndefined();
  });

  test("openai-compatible without baseUrl raises CONFIG", () => {
    const cfg: LlmConfig = { provider: "openai-compatible", model: "m", apiKey: "k" };
    expect(() => createProvider(cfg)).toThrow(AnalyzerError);
    try {
      createProvider(cfg);
    } catch (err) {
      expect((err as AnalyzerError).code).toBe("CONFIG");
    }
  });

  test("anthropic posts to /v1/messages with x-api-key and output_config", async () => {
    const fake = createFakeLlm({ responses: ["{}"] });
    const cfg: LlmConfig = { provider: "anthropic", model: "claude", apiKey: "ak" };
    await createProvider(cfg, fake.fetch).complete(REQ);
    const req = fake.requests[0];
    expect(req?.path).toBe("/v1/messages");
    expect(req?.headers["x-api-key"]).toBe("ak");
    expect(req?.headers["anthropic-version"]).toBe("2023-06-01");
    const body = asObj(req?.body);
    expect(body.system).toBe("sys");
    expect(body.max_tokens).toBe(16_000);
    expect(asObj(asObj(body.output_config).format).type).toBe("json_schema");
  });

  test("gemini posts to generateContent with x-goog-api-key and responseJsonSchema", async () => {
    const fake = createFakeLlm({ responses: ["{}"] });
    const cfg: LlmConfig = { provider: "gemini", model: "gemini-2.5", apiKey: "gk" };
    await createProvider(cfg, fake.fetch).complete(REQ);
    const req = fake.requests[0];
    expect(req?.path).toBe("/v1beta/models/gemini-2.5:generateContent");
    expect(req?.headers["x-goog-api-key"]).toBe("gk");
    const gen = asObj(asObj(req?.body).generationConfig);
    expect(gen.responseMimeType).toBe("application/json");
    expect(gen.responseJsonSchema).toEqual({ type: "object" });
  });

  test("cfg.maxOutputTokens overrides the request default", async () => {
    const fake = createFakeLlm({ responses: ["{}"] });
    const cfg: LlmConfig = { provider: "openai", model: "gpt", apiKey: "k", maxOutputTokens: 1234 };
    await createProvider(cfg, fake.fetch).complete(REQ);
    expect(asObj(fake.requests[0]?.body).max_completion_tokens).toBe(1234);
  });
});

describe("schema conformance (recorded requests)", () => {
  const SCHEMAS = [
    ["llm", toProviderSchema(LlmOutputSchema)],
    ["reduce", toProviderSchema(LlmReduceOutputSchema)],
    ["map", toProviderSchema(MapOutputSchema)],
  ] as const;

  async function record(cfg: LlmConfig, jsonSchema: Record<string, unknown>) {
    const fake = createFakeLlm({ responses: ["{}"] });
    await createProvider(cfg, fake.fetch).complete({ ...REQ, jsonSchema });
    return asObj(fake.requests[0]?.body);
  }

  for (const [label, schema] of SCHEMAS) {
    test(`openai embeds the ${label} schema unchanged with strict json_schema`, async () => {
      const body = await record({ provider: "openai", model: "gpt", apiKey: "k" }, schema);
      const js = asObj(asObj(body.response_format).json_schema);
      expect(js.strict).toBe(true);
      expect(js.schema).toEqual(schema);
    });

    test(`anthropic embeds the ${label} schema unchanged in output_config`, async () => {
      const body = await record({ provider: "anthropic", model: "claude", apiKey: "k" }, schema);
      const format = asObj(asObj(body.output_config).format);
      expect(format.type).toBe("json_schema");
      expect(format.schema).toEqual(schema);
    });

    test(`gemini embeds the ${label} schema unchanged as responseJsonSchema`, async () => {
      const body = await record({ provider: "gemini", model: "gemini-2.5", apiKey: "k" }, schema);
      expect(asObj(body.generationConfig).responseJsonSchema).toEqual(schema);
    });
  }

  test("the embedded llm schema still carries the new nullable keys", async () => {
    interface SchemaNode {
      properties?: Record<string, SchemaNode>;
      items?: SchemaNode;
    }
    const schema = toProviderSchema(LlmOutputSchema);
    const body = await record({ provider: "openai", model: "gpt", apiKey: "k" }, schema);
    const embedded = asObj(asObj(asObj(body.response_format).json_schema).schema) as unknown as SchemaNode;
    expect(embedded.properties?.overview?.properties?.summary).toBeDefined();
    expect(embedded.properties?.overview?.properties?.key_points).toBeDefined();
    expect(embedded.properties?.layers?.items?.properties?.depends_on).toBeDefined();
    expect(embedded.properties?.layers?.items?.properties?.hunks?.items?.properties?.complexity).toBeDefined();
  });
});

describe("transport errors", () => {
  test("non-2xx throws LlmTransportError with status", async () => {
    const fake = createFakeLlm({ responses: [] });
    const cfg: LlmConfig = { provider: "openai", model: "gpt", apiKey: "k" };
    await expect(createProvider(cfg, fake.fetch).complete(REQ)).rejects.toMatchObject({
      name: "LlmTransportError",
      status: 500,
    });
  });

  test("network error throws LlmTransportError with null status", async () => {
    const failing = (() => Promise.reject(new TypeError("network down"))) as typeof fetch;
    const cfg: LlmConfig = { provider: "openai", model: "gpt", apiKey: "k" };
    const err = await createProvider(cfg, failing)
      .complete(REQ)
      .catch((e) => e);
    expect(err).toBeInstanceOf(LlmTransportError);
    expect((err as LlmTransportError).status).toBeNull();
  });
});
