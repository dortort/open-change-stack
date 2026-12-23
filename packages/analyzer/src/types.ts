import type {
  ChangeStackArtifactV1,
  FileContentReader,
  LlmConfig,
  Logger,
  ParsedDiff,
  SnapshotMeta,
  UpstreamCallerFinder,
  VerifierReport,
} from "@open-changestack/schema";

export interface AnalyzeInput {
  diff: ParsedDiff;
  snapshot: SnapshotMeta;
  contents: FileContentReader;
  callers: UpstreamCallerFinder | null;
  llm: LlmConfig;
  prContext?: { title: string; body: string };
  grammarsDir: string;
  fetchImpl?: typeof fetch;
  logger?: Logger;
}

export interface AnalyzeResult {
  artifact: ChangeStackArtifactV1;
  report: VerifierReport;
  mode: "none" | "single" | "map-reduce";
  llmCalls: number;
  estimatedTokens: number;
}

export class AnalyzerError extends Error {
  readonly code: "CONFIG" | "LLM_TRANSPORT" | "LLM_SCHEMA" | "INTERNAL";
  constructor(code: AnalyzerError["code"], message: string) {
    super(message);
    this.name = "AnalyzerError";
    this.code = code;
  }
}
