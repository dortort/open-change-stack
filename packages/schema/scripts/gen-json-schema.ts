import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { LlmOutputSchema } from "../src/llm-output.ts";
import { artifactJsonSchema } from "../src/v1.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "generated");
mkdirSync(outDir, { recursive: true });

const artifactSchema = artifactJsonSchema();
writeFileSync(join(outDir, "changestack-artifact-v1.schema.json"), `${JSON.stringify(artifactSchema, null, 2)}\n`);

const llmSchema = z.toJSONSchema(LlmOutputSchema, { target: "draft-07", io: "output" });
writeFileSync(join(outDir, "llm-output-v1.schema.json"), `${JSON.stringify(llmSchema, null, 2)}\n`);

console.log(`Wrote JSON Schemas to ${outDir}`);
