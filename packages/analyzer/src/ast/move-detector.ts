import type { ParsedDiffFile, ParsedHunk, ParsedLine, SemanticMove } from "@open-changestack/schema";
import {
  JACCARD_MIN,
  LCS_MAX_CELLS,
  LCS_SIM_MIN,
  MOVE_MIN_LINES,
  MOVE_MIN_TOKENS,
  SHINGLE_SIZE,
} from "../constants.ts";

export interface MoveCandidate {
  side: "del" | "add";
  path: string;
  startLine: number;
  endLine: number;
  hunkId: string;
  tokens: string[];
  nonTriviaLines: number;
}

const TRIVIA_RE = /^[\s{}()[\]<>;,.:+\-*/&|!?=]*$/;

function isTrivia(content: string): boolean {
  return TRIVIA_RE.test(content);
}

interface Run {
  startLine: number;
  endLine: number;
  nonTriviaLines: number;
}

function runsForSide(hunk: ParsedHunk, side: "del" | "add"): Run[] {
  const kind = side === "del" ? "del" : "add";
  const lineNo = (line: ParsedLine): number | null => (side === "del" ? line.oldLine : line.newLine);
  const runs: Run[] = [];
  let current: Run | null = null;
  for (const line of hunk.lines) {
    if (line.kind === kind) {
      const n = lineNo(line);
      if (n === null) continue;
      const nonTrivia = isTrivia(line.content) ? 0 : 1;
      if (current === null) current = { startLine: n, endLine: n, nonTriviaLines: nonTrivia };
      else {
        current.endLine = n;
        current.nonTriviaLines += nonTrivia;
      }
    } else if (current !== null) {
      runs.push(current);
      current = null;
    }
  }
  if (current !== null) runs.push(current);
  return runs;
}

export async function moveCandidates(
  files: ParsedDiffFile[],
  tokensFor: (c: Omit<MoveCandidate, "tokens">) => Promise<string[] | null>,
): Promise<MoveCandidate[]> {
  const out: MoveCandidate[] = [];
  for (const file of files) {
    if (file.isBinary || file.isGenerated) continue;
    for (const hunk of file.hunks) {
      for (const side of ["del", "add"] as const) {
        const path = side === "del" ? (file.oldPath ?? file.path) : file.path;
        for (const run of runsForSide(hunk, side)) {
          const partial: Omit<MoveCandidate, "tokens"> = {
            side,
            path,
            startLine: run.startLine,
            endLine: run.endLine,
            hunkId: hunk.id,
            nonTriviaLines: run.nonTriviaLines,
          };
          const tokens = await tokensFor(partial);
          if (tokens === null) continue;
          if (run.nonTriviaLines >= MOVE_MIN_LINES || tokens.length >= MOVE_MIN_TOKENS) {
            out.push({ ...partial, tokens });
          }
        }
      }
    }
  }
  return out;
}

function shingles(tokens: string[]): Set<string> {
  const set = new Set<string>();
  if (tokens.length === 0) return set;
  if (tokens.length < SHINGLE_SIZE) {
    set.add(tokens.join("\u0000"));
    return set;
  }
  for (let i = 0; i + SHINGLE_SIZE <= tokens.length; i++) {
    set.add(tokens.slice(i, i + SHINGLE_SIZE).join("\u0000"));
  }
  return set;
}

export function jaccard3(a: string[], b: string[]): number {
  const sa = shingles(a);
  const sb = shingles(b);
  if (sa.size === 0 && sb.size === 0) return 0;
  let intersection = 0;
  for (const s of sa) if (sb.has(s)) intersection++;
  const union = sa.size + sb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function lcsLength(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const prev = new Array<number>(short.length + 1).fill(0);
  const curr = new Array<number>(short.length + 1).fill(0);
  for (let i = 1; i <= long.length; i++) {
    for (let j = 1; j <= short.length; j++) {
      if (long[i - 1] === short[j - 1]) curr[j] = (prev[j - 1] ?? 0) + 1;
      else curr[j] = Math.max(prev[j] ?? 0, curr[j - 1] ?? 0);
    }
    for (let j = 0; j <= short.length; j++) prev[j] = curr[j] ?? 0;
  }
  return prev[short.length] ?? 0;
}

interface ScoredPair {
  del: MoveCandidate;
  add: MoveCandidate;
  sim: number;
  tokenEdits: number;
  weight: number;
}

export function detectMoves(candidates: MoveCandidate[]): SemanticMove[] {
  const dels = candidates.filter((c) => c.side === "del");
  const adds = candidates.filter((c) => c.side === "add");
  const pairs: ScoredPair[] = [];

  for (const del of dels) {
    for (const add of adds) {
      if (jaccard3(del.tokens, add.tokens) < JACCARD_MIN) continue;
      if (del.tokens.length * add.tokens.length > LCS_MAX_CELLS) continue;
      const lcs = lcsLength(del.tokens, add.tokens);
      const total = del.tokens.length + add.tokens.length;
      const sim = total === 0 ? 0 : (2 * lcs) / total;
      if (sim < LCS_SIM_MIN) continue;
      pairs.push({ del, add, sim, tokenEdits: total - 2 * lcs, weight: sim * total });
    }
  }

  pairs.sort((x, y) => {
    if (y.weight !== x.weight) return y.weight - x.weight;
    if (x.del.path !== y.del.path) return x.del.path < y.del.path ? -1 : 1;
    if (x.del.startLine !== y.del.startLine) return x.del.startLine - y.del.startLine;
    if (x.add.path !== y.add.path) return x.add.path < y.add.path ? -1 : 1;
    return x.add.startLine - y.add.startLine;
  });

  const usedDel = new Set<MoveCandidate>();
  const usedAdd = new Set<MoveCandidate>();
  const moves: SemanticMove[] = [];
  let n = 0;

  for (const pair of pairs) {
    if (usedDel.has(pair.del) || usedAdd.has(pair.add)) continue;
    usedDel.add(pair.del);
    usedAdd.add(pair.add);
    n += 1;
    const similarity = Math.max(LCS_SIM_MIN, Math.round(pair.sim * 10000) / 10000);
    const fromLines = pair.del.endLine - pair.del.startLine + 1;
    const coveredHunkIds = [...new Set([pair.del.hunkId, pair.add.hunkId])];
    const summary =
      `Moved ${fromLines} lines from ${pair.del.path}:${pair.del.startLine}-${pair.del.endLine} ` +
      `to ${pair.add.path}:${pair.add.startLine}-${pair.add.endLine} with ${pair.tokenEdits} token edits.`;
    moves.push({
      id: `m${n}`,
      from: { file: pair.del.path, start_line: pair.del.startLine, end_line: pair.del.endLine, side: "LEFT" },
      to: { file: pair.add.path, start_line: pair.add.startLine, end_line: pair.add.endLine, side: "RIGHT" },
      similarity,
      token_edits: pair.tokenEdits,
      summary: summary.slice(0, 240),
      covered_hunk_ids: coveredHunkIds,
    });
  }

  return moves;
}
