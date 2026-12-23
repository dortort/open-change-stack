import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@actions/core";
import { readEventContext } from "./event.ts";
import { createGitHubClient } from "./github-client.ts";
import { readInputs } from "./inputs.ts";
import { createActionLogger } from "./logger.ts";
import { PipelineError, type PipelineResult, runPipeline } from "./pipeline.ts";

function setOutputs(result: PipelineResult | null, metricsOverride: PipelineResult["metrics"] = null): void {
  const metrics = result?.metrics ?? metricsOverride;
  core.setOutput("skipped", result?.skipped ? "true" : "false");
  core.setOutput("skip-reason", result?.skipReason ?? "");
  core.setOutput("effective-lines", String(metrics?.effectiveLines ?? 0));
  core.setOutput("effective-files", String(metrics?.effectiveFiles ?? 0));
  core.setOutput("effective-hunks", String(metrics?.effectiveHunks ?? 0));
}

async function main(): Promise<void> {
  const env = process.env;
  const logger = createActionLogger();
  let result: PipelineResult | null = null;
  try {
    const inputs = readInputs();
    const event = readEventContext(env);
    const gh = createGitHubClient({
      token: inputs.githubToken,
      apiUrl: env.GITHUB_API_URL ?? "https://api.github.com",
      owner: event.owner,
      repo: event.repo,
    });
    const grammarsDir = join(dirname(fileURLToPath(import.meta.url)), "grammars");
    result = await runPipeline({ inputs, event, gh, env, logger, grammarsDir });
    setOutputs(result);
  } catch (err) {
    setOutputs(result, err instanceof PipelineError ? err.metrics : null);
    core.setFailed(err instanceof Error ? err.message : String(err));
  }
}

await main();
