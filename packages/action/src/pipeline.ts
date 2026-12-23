import { analyze } from "@open-changestack/analyzer";
import {
  type ChangeStackArtifactV1,
  type Logger,
  parseUnifiedDiff,
  type VerifierReport,
} from "@open-changestack/schema";
import { createApiDiffSource, createGitDiffSource, type DiffSource } from "./diff-source.ts";
import type { PrEventContext } from "./event.ts";
import { evaluateLowerBoundGate, type GateDecision } from "./gate.ts";
import { linguistGeneratedMatcher } from "./gitattributes.ts";
import type { GitHubClient } from "./github-client.ts";
import type { ActionInputs } from "./inputs.ts";
import { cleanupRefs, type PublisherDeps, type PublishOutcome, publishArtifact, publishSkip } from "./publisher.ts";
import { writeStepSummary } from "./summary.ts";
import { GENERATOR_VERSION } from "./version.ts";

export interface PipelineDeps {
  inputs: ActionInputs;
  event: PrEventContext;
  gh: GitHubClient;
  env: NodeJS.ProcessEnv;
  logger: Logger;
  fetchImpl?: typeof fetch;
  grammarsDir: string;
  now?: () => string;
}

export interface PipelineResult {
  skipped: boolean;
  skipReason: string;
  metrics: GateDecision["metrics"] | null;
  outcome: PublishOutcome | null;
}

export class PipelineError extends Error {
  readonly metrics: GateDecision["metrics"] | null;
  constructor(message: string, metrics: GateDecision["metrics"] | null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PipelineError";
    this.metrics = metrics;
  }
}

type Parity = { onlyLocal: number; onlyGitHub: number };

export async function runPipeline(deps: PipelineDeps): Promise<PipelineResult> {
  const { inputs, event, gh, env, logger, grammarsDir } = deps;
  const serverUrl = env.GITHUB_SERVER_URL ?? "https://github.com";
  const publisherDeps: PublisherDeps = { gh, logger, serverUrl };

  if (event.action === "closed") {
    const deleted = await cleanupRefs(publisherDeps, event.prNumber);
    logger.info(`Closed pull request #${event.prNumber}: deleted ${deleted.length} change stack ref(s)`);
    await writeStepSummary({
      decision: null,
      skipReason: "Pull request closed",
      outcome: null,
      report: null,
      mode: "closed",
      parity: null,
    });
    return { skipped: true, skipReason: "Pull request closed", metrics: null, outcome: null };
  }

  const pr = await gh.getPull(event.prNumber);

  const skip = async (
    reason: string,
    decision: GateDecision | null,
    parity: Parity | null,
  ): Promise<PipelineResult> => {
    const forceable = decision !== null && !decision.shouldRun && inputs.gate.forceLabel !== "";
    try {
      await publishSkip(publisherDeps, {
        prNumber: event.prNumber,
        headSha: pr.headSha,
        reason,
        commentOnSkip: inputs.commentOnSkip,
        forceLabel: inputs.gate.forceLabel,
        forceable,
      });
      await writeStepSummary({ decision, skipReason: reason, outcome: null, report: null, mode: "skip", parity });
    } catch (err) {
      throw new PipelineError(err instanceof Error ? err.message : String(err), decision?.metrics ?? null, {
        cause: err,
      });
    }
    return { skipped: true, skipReason: reason, metrics: decision?.metrics ?? null, outcome: null };
  };

  if (pr.changedFiles > inputs.maxFiles) {
    return skip(`Pull request changes ${pr.changedFiles} files, above max-files (${inputs.maxFiles})`, null, null);
  }

  const source: DiffSource = inputs.apiOnly
    ? createApiDiffSource({ gh, prNumber: event.prNumber, baseSha: pr.baseSha, headSha: pr.headSha })
    : createGitDiffSource({
        cwd: env.GITHUB_WORKSPACE ?? process.cwd(),
        baseSha: pr.baseSha,
        headSha: pr.headSha,
      });

  await source.mergeBaseSha();
  const isLinguistGenerated = linguistGeneratedMatcher(await source.getGitattributes());
  const diff = await parseUnifiedDiff(await source.getDiffText(), { isLinguistGenerated });

  for (const w of diff.warnings) logger.warn(w);

  if (source.kind === "api") {
    const recheck = await gh.getPull(event.prNumber);
    if (recheck.headSha !== pr.headSha) {
      const reason = `Pull request head moved during the run (${pr.headSha.slice(0, 7)} -> ${recheck.headSha.slice(0, 7)}); re-run to analyze the new head`;
      logger.info(reason);
      return { skipped: true, skipReason: reason, metrics: null, outcome: null };
    }
  }

  if (diff.files.length > inputs.maxFiles) {
    return skip(`Pull request changes ${diff.files.length} files, above max-files (${inputs.maxFiles})`, null, null);
  }

  let parity: Parity | null = null;
  if (source.kind === "git") {
    try {
      const githubText = await gh.getPullDiff(event.prNumber);
      const githubDiff = await parseUnifiedDiff(githubText, { isLinguistGenerated });
      const localIds = new Set(diff.manifest.keys());
      const githubIds = new Set(githubDiff.manifest.keys());
      let onlyLocal = 0;
      let onlyGitHub = 0;
      for (const id of localIds) if (!githubIds.has(id)) onlyLocal += 1;
      for (const id of githubIds) if (!localIds.has(id)) onlyGitHub += 1;
      parity = { onlyLocal, onlyGitHub };
      if (onlyLocal > 0 || onlyGitHub > 0) {
        logger.warn(`Local vs GitHub diff disagree: ${onlyLocal} hunk(s) only in local, ${onlyGitHub} only in GitHub`);
      }
    } catch (err) {
      logger.warn(`Diff parity probe failed and was ignored: ${(err as Error).message}`);
    }
  }

  if (diff.manifest.size === 0) {
    return skip("No diff hunks to analyze", null, parity);
  }

  const decision = evaluateLowerBoundGate(diff.files, pr.labels, inputs.gate);
  if (!decision.shouldRun) {
    return skip(decision.reason, decision, parity);
  }

  try {
    const generatedAt = env.OCS_NOW ?? deps.now?.();
    const analysis = await analyze({
      diff,
      snapshot: {
        repo: `${event.owner}/${event.repo}`,
        prNumber: event.prNumber,
        baseSha: pr.baseSha,
        headSha: pr.headSha,
        generatorVersion: GENERATOR_VERSION,
        ...(generatedAt !== undefined ? { generatedAt } : {}),
      },
      contents: source.contents,
      callers: source.callers,
      llm: inputs.llm,
      prContext: { title: pr.title, body: pr.body },
      grammarsDir,
      ...(deps.fetchImpl !== undefined ? { fetchImpl: deps.fetchImpl } : {}),
      logger,
    });

    const artifact: ChangeStackArtifactV1 = analysis.artifact;
    const outcome = await publishArtifact(publisherDeps, {
      prNumber: event.prNumber,
      artifact,
      storageMode: inputs.storageMode,
    });
    for (const w of outcome.warnings) logger.warn(w);

    const report: VerifierReport = analysis.report;
    await writeStepSummary({
      decision,
      skipReason: null,
      outcome,
      report,
      mode: analysis.mode,
      parity,
    });

    return { skipped: false, skipReason: "", metrics: decision.metrics, outcome };
  } catch (err) {
    throw new PipelineError(err instanceof Error ? err.message : String(err), decision.metrics, { cause: err });
  }
}
