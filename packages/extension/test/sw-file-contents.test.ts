import { describe, expect, it } from "vitest";
import { GhHttpError, getFileContents, type RestDeps } from "../src/background/rest.ts";
import { validateFileContents } from "../src/background/sw.ts";

describe("validateFileContents", () => {
  const REF = "abcdef1234567";

  it("rejects a parent-directory segment", () => {
    expect(validateFileContents("src/../etc/passwd", REF)?.code).toBe("BAD_REQUEST");
    expect(validateFileContents("..", REF)?.code).toBe("BAD_REQUEST");
    expect(validateFileContents("a/./b", REF)?.code).toBe("BAD_REQUEST");
  });

  it("rejects a leading slash", () => {
    expect(validateFileContents("/etc/passwd", REF)?.code).toBe("BAD_REQUEST");
  });

  it("rejects a NUL byte", () => {
    expect(validateFileContents("a\u0000b", REF)?.code).toBe("BAD_REQUEST");
  });

  it("rejects a backslash", () => {
    expect(validateFileContents("a\\b", REF)?.code).toBe("BAD_REQUEST");
  });

  it("rejects an empty or over-long path", () => {
    expect(validateFileContents("", REF)?.code).toBe("BAD_REQUEST");
    expect(validateFileContents("a".repeat(1025), REF)?.code).toBe("BAD_REQUEST");
  });

  it("rejects a ref that is not a 7-40 char hex sha", () => {
    expect(validateFileContents("src/a.ts", "zzz")?.code).toBe("BAD_REQUEST");
    expect(validateFileContents("src/a.ts", "abc")?.code).toBe("BAD_REQUEST");
    expect(validateFileContents("src/a.ts", "main")?.code).toBe("BAD_REQUEST");
  });

  it("accepts a valid path and (case-insensitive) ref", () => {
    expect(validateFileContents("src/a b/x.ts", "ABCDEF7")).toBeNull();
    expect(validateFileContents("src/a.ts", REF)).toBeNull();
  });
});

interface Call {
  url: string;
  headers: Record<string, string>;
}

function fakeFetch(response: { ok: boolean; status: number; body: string; headers?: Record<string, string> }): {
  impl: RestDeps["fetchImpl"];
  calls: Call[];
} {
  const calls: Call[] = [];
  const impl = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return {
      ok: response.ok,
      status: response.status,
      headers: new Headers(response.headers ?? {}),
      text: async () => response.body,
    };
  }) as unknown as RestDeps["fetchImpl"];
  return { impl, calls };
}

describe("getFileContents", () => {
  const REF = "dde9381055164da0323a2dcd872ca96396f009b8";

  it("encodes spaces and unicode per path segment and sends the raw Accept header", async () => {
    const { impl, calls } = fakeFetch({ ok: true, status: 200, body: "x\n" });
    await getFileContents({ fetchImpl: impl, token: null }, "acme", "gateway", "src/a b/\u2603.ts", REF);
    const call = calls[0];
    expect(call?.url).toContain("/contents/src/a%20b/%E2%98%83.ts?ref=");
    expect(call?.headers.Accept).toBe("application/vnd.github.raw");
  });

  it("sends a bearer token when signed in and none when anonymous", async () => {
    const withToken = fakeFetch({ ok: true, status: 200, body: "x" });
    await getFileContents({ fetchImpl: withToken.impl, token: "gho_abc" }, "a", "b", "f.ts", REF);
    expect(withToken.calls[0]?.headers.Authorization).toBe("Bearer gho_abc");

    const anon = fakeFetch({ ok: true, status: 200, body: "x" });
    await getFileContents({ fetchImpl: anon.impl, token: null }, "a", "b", "f.ts", REF);
    expect(anon.calls[0]?.headers.Authorization).toBeUndefined();
  });

  async function caught(promise: Promise<unknown>): Promise<GhHttpError> {
    try {
      await promise;
    } catch (e) {
      if (e instanceof GhHttpError) return e;
      throw e;
    }
    throw new Error("expected getFileContents to throw");
  }

  it("maps a 404 and a 403 to a GhHttpError carrying the status", async () => {
    const notFound = fakeFetch({ ok: false, status: 404, body: "{}" });
    expect(
      (await caught(getFileContents({ fetchImpl: notFound.impl, token: null }, "a", "b", "f.ts", REF))).status,
    ).toBe(404);
    const forbidden = fakeFetch({ ok: false, status: 403, body: "{}" });
    expect(
      (await caught(getFileContents({ fetchImpl: forbidden.impl, token: null }, "a", "b", "f.ts", REF))).status,
    ).toBe(403);
  });

  it("refuses a body over 1 MiB reported by Content-Length", async () => {
    const big = fakeFetch({ ok: true, status: 200, body: "x", headers: { "content-length": String(1_048_577) } });
    expect((await caught(getFileContents({ fetchImpl: big.impl, token: null }, "a", "b", "f.ts", REF))).message).toBe(
      "file too large",
    );
  });

  it("refuses a body over 1 MiB of text even without Content-Length", async () => {
    const big = fakeFetch({ ok: true, status: 200, body: "x".repeat(1_048_577) });
    expect((await caught(getFileContents({ fetchImpl: big.impl, token: null }, "a", "b", "f.ts", REF))).message).toBe(
      "file too large",
    );
  });
});
