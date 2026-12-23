import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  buildInlineEnvelope,
  bytesToBase64,
  type ChangeStackArtifactV1,
  ChangeStackArtifactV1Schema,
  CodecError,
  decodeArtifact,
  encodeArtifact,
  extractEnvelopeFromMarkdown,
  fitsInline,
  PAYLOAD_INLINE_MAX_CHARS,
  parseEnvelope,
  renderPayloadBlock,
  serializeEnvelope,
} from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sampleArtifact = ChangeStackArtifactV1Schema.parse(
  JSON.parse(readFileSync(join(here, "..", "..", "test-support", "fixtures", "sample.artifact.json"), "utf8")),
) as ChangeStackArtifactV1;

describe("T1: artifact codec round trip", () => {
  it("encodes and decodes to a deep-equal artifact", async () => {
    const encoded = await encodeArtifact(sampleArtifact);
    expect(encoded.gzipBytes).toBeGreaterThan(0);
    expect(encoded.jsonChars).toBe(JSON.stringify(sampleArtifact).length);
    const decoded = await decodeArtifact(encoded.data);
    expect(decoded).toEqual(sampleArtifact);
  });
});

describe("decodeArtifact on corrupt gzip", () => {
  async function expectGzipError(data: string): Promise<void> {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", listener);
    try {
      let caught: unknown;
      try {
        await decodeArtifact(data);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(CodecError);
      expect((caught as CodecError).code).toBe("GZIP");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  }

  it("rejects valid base64 that is not gzip without leaking a rejection", async () => {
    const notGzip = bytesToBase64(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
    await expectGzipError(notGzip);
  });

  it("rejects a truncated gzip stream without leaking a rejection", async () => {
    const encoded = await encodeArtifact(sampleArtifact);
    const bytes = base64ToBytes(encoded.data);
    const truncated = bytes.subarray(0, bytes.length - 5);
    await expectGzipError(bytesToBase64(truncated));
  });
});

describe("transport envelopes", () => {
  it("round trips an inline envelope through serialize/parse", () => {
    const env = buildInlineEnvelope("dde9381055164da0323a2dcd872ca96396f009b8", "SGVsbG8=");
    const text = serializeEnvelope(env);
    expect(text.startsWith('{"mode":"inline"')).toBe(true);
    expect(parseEnvelope(text)).toEqual(env);
  });

  it("rejects non-JSON and schema-invalid envelopes", () => {
    expect(parseEnvelope("not json")).toBeNull();
    expect(parseEnvelope("{}")).toBeNull();
    expect(
      parseEnvelope('{"mode":"inline","v":"1.0","sha":"x","encoding":"gzip+base64","data":"d","extra":1}'),
    ).toBeNull();
    expect(parseEnvelope('{"mode":"other","v":"1.0"}')).toBeNull();
  });
});

describe("extractEnvelopeFromMarkdown", () => {
  const env = buildInlineEnvelope("deadbeefdeadbeef", "QUJD");

  it("extracts the payload block rendered inside details", () => {
    const body = `## Change Stack\n\n${renderPayloadBlock(env, 2048)}\n`;
    expect(extractEnvelopeFromMarkdown(body)).toEqual(env);
  });

  it("takes the last column-0 fence after a details line", () => {
    const first = buildInlineEnvelope("1111111", "QQ==");
    const body = `${renderPayloadBlock(first, 1)}\n\n${renderPayloadBlock(env, 2)}`;
    expect(extractEnvelopeFromMarkdown(body)).toEqual(env);
  });

  it("ignores indented and non-column-0 fences", () => {
    const body = ["<details>", "    ```changestack-v1", `    ${serializeEnvelope(env)}`, "    ```", "</details>"].join(
      "\n",
    );
    expect(extractEnvelopeFromMarkdown(body)).toBeNull();
  });

  it("ignores a fence that is not preceded by a details line", () => {
    const body = ["```changestack-v1", serializeEnvelope(env), "```"].join("\n");
    expect(extractEnvelopeFromMarkdown(body)).toBeNull();
  });
});

describe("payload block rendering", () => {
  it("renders a stable details block", () => {
    const env = buildInlineEnvelope("dde9381055164da0323a2dcd872ca96396f009b8", "QUJD");
    expect(renderPayloadBlock(env, 2048)).toMatchSnapshot();
  });
});

describe("fitsInline", () => {
  it("is true at the limit and false above it", () => {
    expect(fitsInline("a".repeat(PAYLOAD_INLINE_MAX_CHARS))).toBe(true);
    expect(fitsInline("a".repeat(PAYLOAD_INLINE_MAX_CHARS + 1))).toBe(false);
  });
});
