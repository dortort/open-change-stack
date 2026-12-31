export const SINGLE_PASS_MAX_TOKENS = 60_000;
export const MAP_BATCH_MAX_TOKENS = 15_000;
export const CHARS_PER_TOKEN = 4;
export const SHINGLE_SIZE = 3;
export const JACCARD_MIN = 0.65;
export const LCS_SIM_MIN = 0.85;
export const MOVE_MIN_LINES = 8;
export const MOVE_MIN_TOKENS = 40;
export const LCS_MAX_CELLS = 4_000_000;
export const MAX_FILE_BYTES = 1_048_576;
export const MAX_UPSTREAM_CALLERS = 50;
export const MAX_CALLER_SYMBOLS = 50;
export const MAX_HUNK_PROMPT_CHARS = 48_000;
export const RETRY_FEEDBACK_MAX_CHARS = 4_000;
export const MAX_SUGGESTION_CHARS = 2_000;
export const MAX_SUGGESTION_LINES = 30;
export const MAX_LIST_ITEMS = 20;
export const MAX_LIST_ITEM_CHARS = 200;
export const QUOTE_MIN_LINE_CHARS = 12;
export const QUOTE_MAX_LINES = 3;

export const PROSE_LIMITS = {
  summary: 500,
  keyPoint: 200,
  keyPointsMax: 5,
  layerTitle: 72,
  diagramTitle: 80,
  explanation: 720,
  note: 240,
  dependsOnMax: 6,
  refTitle: 60,
} as const;

export const SINGLE_PASS_MAX_OUTPUT_TOKENS = 12_000;
export const SINGLE_PASS_OUTPUT_BASE_TOKENS = 4_000;
export const SINGLE_PASS_OUTPUT_TOKENS_PER_HUNK = 80;
export const MAP_BATCH_MAX_HUNKS = 120;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function estimateSinglePassOutputTokens(hunks: number): number {
  return SINGLE_PASS_OUTPUT_BASE_TOKENS + SINGLE_PASS_OUTPUT_TOKENS_PER_HUNK * hunks;
}
