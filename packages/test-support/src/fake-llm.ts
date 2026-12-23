import { createServer } from "node:http";

export interface FakeLlmRequest {
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

type ResponseEntry = string | ((req: FakeLlmRequest) => string);

interface Handled {
  status: number;
  json: unknown;
}

function wrapResponse(path: string, text: string): unknown {
  if (path.endsWith(":generateContent")) {
    return { candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] };
  }
  if (path.endsWith("/v1/messages")) {
    return { content: [{ type: "text", text }], stop_reason: "end_turn" };
  }
  return { choices: [{ message: { content: text }, finish_reason: "stop" }] };
}

export function createFakeLlm(o: { responses: ResponseEntry[] }): {
  fetch: typeof fetch;
  requests: FakeLlmRequest[];
  listen(): Promise<{ url: string; close(): Promise<void> }>;
} {
  const requests: FakeLlmRequest[] = [];
  let index = 0;

  const handle = (path: string, headers: Record<string, string>, body: unknown): Handled => {
    const req: FakeLlmRequest = { path, headers, body };
    requests.push(req);
    const entry = o.responses[index];
    index += 1;
    if (entry === undefined) return { status: 500, json: { error: "fake-llm responses exhausted" } };
    const text = typeof entry === "function" ? entry(req) : entry;
    return { status: 200, json: wrapResponse(path, text) };
  };

  const headersToRecord = (h: Headers): Record<string, string> => {
    const out: Record<string, string> = {};
    h.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  };

  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url).pathname;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const bodyText = typeof init?.body === "string" ? init.body : "";
    let parsed: unknown = null;
    try {
      parsed = bodyText === "" ? null : JSON.parse(bodyText);
    } catch {
      parsed = bodyText;
    }
    const result = handle(path, headersToRecord(headers), parsed);
    return new Response(JSON.stringify(result.json), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  return {
    fetch: fakeFetch,
    requests,
    listen(): Promise<{ url: string; close(): Promise<void> }> {
      const server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk) => chunks.push(chunk as Buffer));
        req.on("end", () => {
          const bodyText = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown = null;
          try {
            parsed = bodyText === "" ? null : JSON.parse(bodyText);
          } catch {
            parsed = bodyText;
          }
          const headers: Record<string, string> = {};
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers[key] = value;
            else if (Array.isArray(value)) headers[key] = value.join(", ");
          }
          const result = handle(req.url ?? "/", headers, parsed);
          res.writeHead(result.status, { "content-type": "application/json" });
          res.end(JSON.stringify(result.json));
        });
      });
      return new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
          const address = server.address();
          const port = typeof address === "object" && address !== null ? address.port : 0;
          resolve({
            url: `http://127.0.0.1:${port}`,
            close: () =>
              new Promise<void>((res) => {
                server.close(() => res());
              }),
          });
        });
      });
    },
  };
}
