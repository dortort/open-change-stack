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

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
