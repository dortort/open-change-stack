import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const GRAMMARS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "packages",
  "analyzer",
  "grammars",
);
