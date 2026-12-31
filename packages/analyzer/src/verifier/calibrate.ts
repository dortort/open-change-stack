export interface CalibrateFinding {
  id: string;
  title: string;
  explanationFull: string;
  file: string;
}

export interface CalibrateResult {
  kept: Set<string>;
  refutedIds: string[];
  staleIds: string[];
}

const SELF_REFUTED_GUARD =
  /\b(but|however|although|though|except|unless|yet|whereas|still|otherwise|if|when|only|once|after|before|until|with|then|should|would|must)\b/;

const AFFIRM = "correct|fine|consistent|safe|valid|ok|okay|intended|expected|acceptable|harmless|reasonable|sound";

const SELF_REFUTED_PATTERNS: RegExp[] = [
  new RegExp(
    `\\b(?:this|that|it|the (?:code|change|logic|implementation|behaviou?r|handling|check|value|usage|ordering|default))\\s+(?:is|are|looks|seems|appears|remains|stays)\\s+(?:(?:already|actually|therefore|thus)\\s+)?(?:${AFFIRM})(?:,?\\s+(?:and\\s+)?(?:${AFFIRM}))*\\s*[.!?)\\]]*$`,
  ),
  /\b(?:no|not an?)\s+(?:real\s+|actual\s+)?(?:issue|bug|defect|problem|regression|concern)\b(?!\s+tests?\b)/,
  /\b(?:no|nothing)\s+(?:change|fix|action)s?\s+(?:is\s+)?(?:needed|required|necessary)\b/,
  /\bworks?\s+as\s+(?:intended|expected|designed)\b/,
  /\b(?:this|the)\s+(?:finding|warning|concern|note)\s+(?:can|may)\s+(?:be\s+)?(?:safely\s+)?(?:ignored|disregarded)\b/,
  /\bfalse\s+(?:alarm|positive)\b/,
];

const STALE_SCOPE_FILE =
  /(?:^|\/)(?:\.github\/workflows\/[^/]+\.ya?ml|action\.ya?ml|package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Dockerfile[^/]*|go\.(?:mod|sum)|Cargo\.(?:toml|lock)|requirements[^/]*\.txt|pyproject\.toml|Gemfile(?:\.lock)?)$/;

const STALE_SCOPE_TEXT = /\buses:|\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+|\bnpm\b/i;

const STALE_CLAIM_PATTERNS: RegExp[] = [
  /\b(?:version|release|tag|action|package|v\d+(?:\.\d+){0,2})\b[^.;]{0,80}?\b(?:does\s+not|doesn't|did\s+not|do\s+not|don't|has\s+not\s+been|hasn't\s+been|have\s+not\s+been|is\s+not|isn't|was\s+never)\s+(?:yet\s+)?(?:exist|released|published)\b/i,
  /\b(?:non-?existent|unreleased|unpublished|fictional)\s+(?:version|release|tag|action|package)\b/i,
  /\b(?:latest|newest|current)\s+(?:stable\s+)?(?:version|release)\s+(?:is|was)\s+v?\d/i,
];

function stripQuotedMarker(text: string): string {
  return text.replace(/\s*\[quoted code removed\]\s*$/, "");
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/);
}

function isSelfRefuted(explanationFull: string): boolean {
  const sentences = splitSentences(stripQuotedMarker(explanationFull));
  const last = (sentences[sentences.length - 1] ?? "").toLowerCase();
  if (SELF_REFUTED_GUARD.test(last)) return false;
  return SELF_REFUTED_PATTERNS.some((re) => re.test(last));
}

function isStaleClaim(f: CalibrateFinding): boolean {
  const explanation = stripQuotedMarker(f.explanationFull);
  const inScope = STALE_SCOPE_FILE.test(f.file) || STALE_SCOPE_TEXT.test(`${f.title}\n${explanation}`);
  if (!inScope) return false;
  const sentences = [...splitSentences(f.title), ...splitSentences(explanation)];
  return sentences.some((s) => STALE_CLAIM_PATTERNS.some((re) => re.test(s)));
}

export function calibrate(findings: CalibrateFinding[]): CalibrateResult {
  const kept = new Set<string>();
  const refutedIds: string[] = [];
  const staleIds: string[] = [];
  for (const f of findings) {
    const refuted = isSelfRefuted(f.explanationFull);
    const stale = isStaleClaim(f);
    if (refuted) refutedIds.push(f.id);
    if (stale) staleIds.push(f.id);
    if (!refuted && !stale) kept.add(f.id);
  }
  return { kept, refutedIds, staleIds };
}
