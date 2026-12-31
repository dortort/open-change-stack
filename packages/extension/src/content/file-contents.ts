import type { PrCoords } from "../shared/storage-keys.ts";
import { rpc } from "./rpc-client.ts";

export type FileLinesResult =
  | { ok: true; lines: string[] }
  | { ok: false; reason: "unavailable" | "too-large" | "error" };

const MAX_ENTRIES = 64;
const cache = new Map<string, Promise<FileLinesResult>>();

function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function touch(key: string, promise: Promise<FileLinesResult>): void {
  cache.delete(key);
  cache.set(key, promise);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function fetchFileLines(coords: PrCoords, ref: string, path: string): Promise<FileLinesResult> {
  const key = `${ref}\u0000${path}`;
  const existing = cache.get(key);
  if (existing) {
    cache.delete(key);
    cache.set(key, existing);
    return existing;
  }

  const promise = (async (): Promise<FileLinesResult> => {
    const res = await rpc({ type: "gh.fileContents", owner: coords.owner, repo: coords.repo, path, ref });
    if (res.ok) return { ok: true, lines: splitLines(res.data.text) };
    if (res.error.code === "HTTP" && res.error.message === "file too large") {
      return { ok: false, reason: "too-large" };
    }
    if (res.error.code === "UNAUTHENTICATED" || res.error.code === "HTTP" || res.error.code === "BAD_REQUEST") {
      return { ok: false, reason: "unavailable" };
    }
    return { ok: false, reason: "error" };
  })().then(
    (result) => {
      if (!result.ok) cache.delete(key);
      return result;
    },
    (err) => {
      cache.delete(key);
      throw err;
    },
  );

  touch(key, promise);
  return promise;
}
