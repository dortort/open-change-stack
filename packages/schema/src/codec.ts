import { z } from "zod";
import { base64ToBytes, bytesToBase64 } from "./base64.ts";
import { PAYLOAD_FENCE_INFO, PAYLOAD_INLINE_MAX_CHARS } from "./constants.ts";
import { type ChangeStackArtifactV1, ChangeStackArtifactV1Schema } from "./v1.ts";

export interface InlineEnvelope {
  mode: "inline";
  v: "1.0";
  sha: string;
  encoding: "gzip+base64";
  data: string;
}

export interface RefPointerEnvelope {
  mode: "git-ref";
  v: "1.0";
  sha: string;
  ref: string;
  blob_sha: string;
  size_bytes: number;
}

export type TransportEnvelope = InlineEnvelope | RefPointerEnvelope;

const InlineEnvelopeSchema = z.strictObject({
  mode: z.literal("inline"),
  v: z.literal("1.0"),
  sha: z.string(),
  encoding: z.literal("gzip+base64"),
  data: z.string(),
});

const RefPointerEnvelopeSchema = z.strictObject({
  mode: z.literal("git-ref"),
  v: z.literal("1.0"),
  sha: z.string(),
  ref: z.string(),
  blob_sha: z.string(),
  size_bytes: z.number(),
});

export const TransportEnvelopeSchema: z.ZodType<TransportEnvelope> = z.discriminatedUnion("mode", [
  InlineEnvelopeSchema,
  RefPointerEnvelopeSchema,
]);

export interface EncodedArtifact {
  data: string;
  gzipBytes: number;
  jsonChars: number;
}

export class CodecError extends Error {
  readonly code: "BASE64" | "GZIP" | "JSON" | "SCHEMA";
  constructor(code: CodecError["code"], message: string) {
    super(message);
    this.name = "CodecError";
    this.code = code;
  }
}

async function runStream(stream: CompressionStream | DecompressionStream, bytes: Uint8Array): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const pump = (async () => {
    await writer.write(bytes as Uint8Array<ArrayBuffer>);
    await writer.close();
  })();
  const read = new Response(stream.readable).arrayBuffer();
  const [, buffer] = await Promise.all([pump, read]);
  return new Uint8Array(buffer);
}

export async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  return runStream(new CompressionStream("gzip"), bytes);
}

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  return runStream(new DecompressionStream("gzip"), bytes);
}

export async function encodeArtifact(a: ChangeStackArtifactV1): Promise<EncodedArtifact> {
  const json = JSON.stringify(a);
  const gz = await gzip(new TextEncoder().encode(json));
  return { data: bytesToBase64(gz), gzipBytes: gz.length, jsonChars: json.length };
}

export async function decodeArtifact(data: string): Promise<ChangeStackArtifactV1> {
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(data);
  } catch (err) {
    throw new CodecError("BASE64", `Invalid base64 payload: ${(err as Error).message}`);
  }
  let json: string;
  try {
    const raw = await gunzip(bytes);
    json = new TextDecoder().decode(raw);
  } catch (err) {
    throw new CodecError("GZIP", `Failed to gunzip payload: ${(err as Error).message}`);
  }
  let obj: unknown;
  try {
    obj = JSON.parse(json);
  } catch (err) {
    throw new CodecError("JSON", `Payload is not valid JSON: ${(err as Error).message}`);
  }
  const parsed = ChangeStackArtifactV1Schema.safeParse(obj);
  if (!parsed.success) {
    throw new CodecError("SCHEMA", z.prettifyError(parsed.error));
  }
  return parsed.data;
}

export function buildInlineEnvelope(sha: string, data: string): InlineEnvelope {
  return { mode: "inline", v: "1.0", sha, encoding: "gzip+base64", data };
}

export function buildRefPointerEnvelope(
  sha: string,
  ref: string,
  blobSha: string,
  sizeBytes: number,
): RefPointerEnvelope {
  return { mode: "git-ref", v: "1.0", sha, ref, blob_sha: blobSha, size_bytes: sizeBytes };
}

export function serializeEnvelope(e: TransportEnvelope): string {
  if (e.mode === "inline") {
    return JSON.stringify({ mode: e.mode, v: e.v, sha: e.sha, encoding: e.encoding, data: e.data });
  }
  return JSON.stringify({
    mode: e.mode,
    v: e.v,
    sha: e.sha,
    ref: e.ref,
    blob_sha: e.blob_sha,
    size_bytes: e.size_bytes,
  });
}

export function parseEnvelope(text: string): TransportEnvelope | null {
  let obj: unknown;
  try {
    obj = JSON.parse(text.trim());
  } catch {
    return null;
  }
  const parsed = TransportEnvelopeSchema.safeParse(obj);
  return parsed.success ? parsed.data : null;
}

export function fitsInline(data: string): boolean {
  return data.length <= PAYLOAD_INLINE_MAX_CHARS;
}

export function formatSizeKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function renderPayloadBlock(e: TransportEnvelope, sizeBytes: number): string {
  const sha7 = e.sha.slice(0, 7);
  const size = formatSizeKb(sizeBytes);
  return [
    "<details>",
    `<summary>Open Change Stack Payload (v1.0 · sha:${sha7} · ${size})</summary>`,
    "",
    `\`\`\`${PAYLOAD_FENCE_INFO}`,
    serializeEnvelope(e),
    "```",
    "",
    "</details>",
  ].join("\n");
}

export function extractEnvelopeFromMarkdown(body: string): TransportEnvelope | null {
  const lines = body.split("\n");
  const openFence = `\`\`\`${PAYLOAD_FENCE_INFO}`;
  let sawDetails = false;
  let candidate: string | null = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (line === "<details>") sawDetails = true;
    if (sawDetails && line === openFence) {
      const contentLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j] !== "```") {
        contentLines.push(lines[j] as string);
        j++;
      }
      if (j < lines.length) {
        candidate = contentLines.join("\n");
      }
      i = j + 1;
      continue;
    }
    i++;
  }
  if (candidate === null) return null;
  return parseEnvelope(candidate);
}
