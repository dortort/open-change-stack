import type { LlmConfig, LlmProviderId } from "@open-changestack/schema";
import { AnalyzerError } from "../types.ts";

export interface LlmRequest {
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
}

export interface LlmResponse {
  text: string;
  finishReason: "stop" | "length" | "refusal" | "other";
}

export interface LlmProvider {
  readonly id: LlmProviderId;
  complete(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse>;
}

export class LlmTransportError extends Error {
  readonly status: number | null;
  readonly bodySnippet: string;
  constructor(message: string, status: number | null, bodySnippet: string) {
    super(message);
    this.name = "LlmTransportError";
    this.status = status;
    this.bodySnippet = bodySnippet;
  }
}

const DEFAULT_TIMEOUT_MS = 300_000;

interface ProviderEndpoint {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  extract(json: unknown): LlmResponse;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function buildEndpoint(cfg: LlmConfig, req: LlmRequest): ProviderEndpoint {
  const maxOutputTokens = cfg.maxOutputTokens ?? req.maxOutputTokens;
  switch (cfg.provider) {
    case "openai":
    case "openai-compatible": {
      let url: string;
      if (cfg.provider === "openai") {
        url = "https://api.openai.com/v1/chat/completions";
      } else {
        const base = (cfg.baseUrl ?? "").replace(/\/+$/, "");
        if (base === "")
          throw new AnalyzerError("CONFIG", "llm-base-url is required for the openai-compatible provider");
        url = `${base}/chat/completions`;
      }
      const tokenKey = cfg.provider === "openai" ? "max_completion_tokens" : "max_tokens";
      return {
        url,
        headers: { Authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json" },
        body: {
          model: cfg.model,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.user },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema },
          },
          [tokenKey]: maxOutputTokens,
        },
        extract(json: unknown): LlmResponse {
          const root = asRecord(json);
          const choice = asRecord((root.choices as unknown[] | undefined)?.[0]);
          const message = asRecord(choice.message);
          if (message.refusal !== undefined && message.refusal !== null) {
            return { text: "", finishReason: "refusal" };
          }
          const content = typeof message.content === "string" ? message.content : "";
          const reason = choice.finish_reason;
          const finishReason = reason === "length" ? "length" : reason === "stop" ? "stop" : "other";
          return { text: content, finishReason };
        },
      };
    }
    case "anthropic":
      return {
        url: "https://api.anthropic.com/v1/messages",
        headers: { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: {
          model: cfg.model,
          max_tokens: maxOutputTokens,
          system: req.system,
          messages: [{ role: "user", content: req.user }],
          output_config: { format: { type: "json_schema", schema: req.jsonSchema } },
        },
        extract(json: unknown): LlmResponse {
          const root = asRecord(json);
          const blocks = Array.isArray(root.content) ? root.content : [];
          const text = blocks
            .map(asRecord)
            .filter((b) => b.type === "text" && typeof b.text === "string")
            .map((b) => b.text as string)
            .join("");
          const stop = root.stop_reason;
          const finishReason =
            stop === "max_tokens"
              ? "length"
              : stop === "refusal"
                ? "refusal"
                : stop === "end_turn" || stop === "stop_sequence"
                  ? "stop"
                  : "other";
          return { text, finishReason };
        },
      };
    case "gemini":
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent`,
        headers: { "x-goog-api-key": cfg.apiKey, "content-type": "application/json" },
        body: {
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: "user", parts: [{ text: req.user }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseJsonSchema: req.jsonSchema,
            maxOutputTokens: maxOutputTokens,
          },
        },
        extract(json: unknown): LlmResponse {
          const root = asRecord(json);
          const candidate = asRecord((root.candidates as unknown[] | undefined)?.[0]);
          const parts = Array.isArray(asRecord(candidate.content).parts)
            ? (asRecord(candidate.content).parts as unknown[])
            : [];
          const text = parts
            .map(asRecord)
            .filter((p) => typeof p.text === "string")
            .map((p) => p.text as string)
            .join("");
          const reason = candidate.finishReason;
          const finishReason =
            reason === "MAX_TOKENS"
              ? "length"
              : reason === "STOP"
                ? "stop"
                : reason === "SAFETY" || reason === "RECITATION" || reason === "PROHIBITED_CONTENT"
                  ? "refusal"
                  : "other";
          return { text, finishReason };
        },
      };
    default: {
      const never: never = cfg.provider;
      throw new AnalyzerError("CONFIG", `Unknown provider: ${String(never)}`);
    }
  }
}

export function createProvider(cfg: LlmConfig, fetchImpl?: typeof fetch): LlmProvider {
  const doFetch = fetchImpl ?? fetch;
  if (cfg.provider === "openai-compatible" && (cfg.baseUrl ?? "").replace(/\/+$/, "") === "") {
    throw new AnalyzerError("CONFIG", "llm-base-url is required for the openai-compatible provider");
  }
  const timeoutMs = cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    id: cfg.provider,
    async complete(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse> {
      const endpoint = buildEndpoint(cfg, req);
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
      let response: Response;
      try {
        response = await doFetch(endpoint.url, {
          method: "POST",
          headers: endpoint.headers,
          body: JSON.stringify(endpoint.body),
          signal: combined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new LlmTransportError(`LLM request to ${cfg.provider} failed: ${message}`, null, "");
      }
      if (!response.ok) {
        const bodySnippet = (await response.text().catch(() => "")).slice(0, 500);
        throw new LlmTransportError(
          `LLM request to ${cfg.provider} returned HTTP ${response.status}`,
          response.status,
          bodySnippet,
        );
      }
      let json: unknown;
      try {
        json = await response.json();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new LlmTransportError(`LLM response from ${cfg.provider} was not JSON: ${message}`, response.status, "");
      }
      return endpoint.extract(json);
    },
  };
}
