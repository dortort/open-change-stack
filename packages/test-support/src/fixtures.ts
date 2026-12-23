import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FileContentReader, SnapshotMeta, UpstreamCallerFinder } from "@open-changestack/schema";

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function fixturePath(name: string): string {
  return join(FIXTURES_DIR, name);
}

export function readFixture(name: string): Promise<string> {
  return readFile(fixturePath(name), "utf8");
}

export const GATEWAY_SHAS: { base: string; head: string } = {
  base: "e2f790679693cb6039c395f5bd1ccd994900416e",
  head: "dde9381055164da0323a2dcd872ca96396f009b8",
};

export const GATEWAY_META: SnapshotMeta & { model: string } = {
  repo: "acme/gateway",
  prNumber: 42,
  baseSha: GATEWAY_SHAS.base,
  headSha: GATEWAY_SHAS.head,
  generatorVersion: "1.0.0",
  generatedAt: "2026-01-01T00:00:00.000Z",
  model: "fake-model",
};

export function gatewayContents(): FileContentReader {
  return {
    async read(path: string, side: "base" | "head"): Promise<string | null> {
      const file = join(FIXTURES_DIR, "gateway", side, path);
      try {
        return await readFile(file, "utf8");
      } catch {
        return null;
      }
    },
  };
}

export const gatewayCallers: UpstreamCallerFinder = {
  async find(): Promise<string[]> {
    return ["src/server.ts"];
  },
};

export function gatewayIsLinguistGenerated(path: string): boolean {
  return path.startsWith("src/generated/");
}
