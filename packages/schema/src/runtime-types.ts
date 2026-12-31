export interface FileContentReader {
  read(path: string, side: "base" | "head"): Promise<string | null>;
}

export interface UpstreamCallerFinder {
  find(symbols: string[], excludePaths: string[]): Promise<string[]>;
}

export type LlmProviderId = "openai" | "anthropic" | "gemini" | "openai-compatible";

export interface LlmConfig {
  provider: LlmProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface SnapshotMeta {
  repo: string;
  prNumber: number;
  baseSha: string;
  headSha: string;
  generatorVersion: string;
  generatedAt?: string;
}

export interface Logger {
  info(m: string): void;
  warn(m: string): void;
  debug(m: string): void;
}

export interface VerifierReport {
  purgedHunkIds: string[];
  droppedLayerIds: string[];
  repointedFindingIds: string[];
  droppedFindingIds: string[];
  clampedFindingIds: string[];
  nulledDiagramLayerIds: string[];
  fallbackHunkIds: string[];
  renamedIds: Array<{ from: string; to: string }>;
  truncatedFields: string[];
  droppedSuggestionIds: string[];
  quotedCodeRemovedFields: string[];
  refutedFindingIds: string[];
  staleClaimFindingIds: string[];
  humanizedFields: string[];
  droppedDependsOn: string[];
  backfilledNoteHunkIds: string[];
}
