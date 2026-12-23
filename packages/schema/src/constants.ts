export const SCHEMA_VERSION = "1.0" as const;
export const HUNK_ID_RE = /^h_[0-9a-f]{12}$/;
export const STICKY_MARKER = "<!-- open-changestack:sticky-v1 -->";
export const PAYLOAD_FENCE_INFO = "changestack-v1";
export const PAYLOAD_INLINE_MAX_CHARS = 48_000;
export const COMMENT_MAX_CHARS = 65_536;
export const REF_NAMESPACE = "refs/changestack/";
export const REF_BLOB_PATH = "changestack.v1.json.gz";
export const FALLBACK_LAYER_ID = "layer-uncategorized";
export const FALLBACK_LAYER_TITLE = "Remaining Changes";
export const GENERATED_LAYER_ID = "layer-generated";
export const GENERATED_LAYER_TITLE = "Lockfiles & Generated Assets";
export const OTHER_COHORT_ID = "cohort-other";
export const OTHER_COHORT_TITLE = "Other changes";
export const OTHER_COHORT_INTENT = "Changes placed by deterministic rules rather than by the synthesis model.";
export const FALLBACK_LAYER_RATIONALE =
  "Hunks that no other layer claimed. They are listed here so every change in the diff remains reviewable.";
export const GENERATED_LAYER_RATIONALE =
  "Classified by file name or base-branch .gitattributes as lockfiles, minified bundles or generated code. Not analyzed by AI: review these hunks yourself.";
export const CLIENT_REMAINING_LAYER_ID = "client-remaining";
export const CLIENT_REMAINING_LAYER_TITLE = "Remaining changes";
export const RESERVED_LAYER_IDS = [FALLBACK_LAYER_ID, GENERATED_LAYER_ID, CLIENT_REMAINING_LAYER_ID] as const;
export const RESERVED_COHORT_IDS = [OTHER_COHORT_ID] as const;
export const LOCKFILE_BASENAMES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "Cargo.lock"] as const;
export const MINIFIED_SUFFIXES = [".min.js"] as const;

export function refNameFor(prNumber: number, headSha: string): string {
  return `${REF_NAMESPACE}pr-${prNumber}/${headSha}`;
}

export function refPrefixFor(prNumber: number): string {
  return `${REF_NAMESPACE}pr-${prNumber}/`;
}
