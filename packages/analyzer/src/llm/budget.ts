import type { PromptHunk } from "./prompt.ts";

export interface Batch {
  directories: string[];
  hunkIds: string[];
  tokens: number;
}

function dirname(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? "" : path.slice(0, idx);
}

interface DirGroup {
  dir: string;
  rank: number;
  files: Array<{ path: string; hunks: PromptHunk[] }>;
  tokens: number;
}

function groupByDir(hunks: PromptHunk[], readingOrder: string[]): DirGroup[] {
  const orderIndex = new Map<string, number>();
  readingOrder.forEach((p, i) => {
    orderIndex.set(p, i);
  });

  const dirs = new Map<string, DirGroup>();
  const fileByKey = new Map<string, { path: string; hunks: PromptHunk[] }>();

  for (const ph of hunks) {
    const path = ph.hunk.path;
    const dir = dirname(path);
    let group = dirs.get(dir);
    if (group === undefined) {
      group = { dir, rank: Number.POSITIVE_INFINITY, files: [], tokens: 0 };
      dirs.set(dir, group);
    }
    const fileKey = `${dir}\u0000${path}`;
    let file = fileByKey.get(fileKey);
    if (file === undefined) {
      file = { path, hunks: [] };
      fileByKey.set(fileKey, file);
      group.files.push(file);
    }
    file.hunks.push(ph);
    group.tokens += ph.tokens;
    const idx = orderIndex.get(path);
    if (idx !== undefined && idx < group.rank) group.rank = idx;
  }

  const groups = [...dirs.values()];
  for (const group of groups) {
    group.files.sort((a, b) => {
      const ia = orderIndex.get(a.path) ?? Number.POSITIVE_INFINITY;
      const ib = orderIndex.get(b.path) ?? Number.POSITIVE_INFINITY;
      if (ia !== ib) return ia - ib;
      return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
    });
  }
  groups.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0;
  });
  return groups;
}

export function planBatches(
  hunks: PromptHunk[],
  readingOrder: string[],
  maxTokens: number,
  maxHunks: number,
): Batch[] {
  const groups = groupByDir(hunks, readingOrder);
  const batches: Batch[] = [];

  let dirsInBatch: string[] = [];
  let hunkIds: string[] = [];
  let tokens = 0;

  const flush = (): void => {
    if (hunkIds.length === 0) return;
    batches.push({ directories: dirsInBatch, hunkIds, tokens });
    dirsInBatch = [];
    hunkIds = [];
    tokens = 0;
  };

  const addHunk = (dir: string, ph: PromptHunk): void => {
    if (hunkIds.length > 0 && (tokens + ph.tokens > maxTokens || hunkIds.length >= maxHunks)) flush();
    if (dirsInBatch[dirsInBatch.length - 1] !== dir) dirsInBatch.push(dir);
    hunkIds.push(ph.hunk.id);
    tokens += ph.tokens;
  };

  const addFile = (dir: string, file: { path: string; hunks: PromptHunk[] }): void => {
    const fileTokens = file.hunks.reduce((sum, ph) => sum + ph.tokens, 0);
    if (fileTokens <= maxTokens) {
      if (tokens + fileTokens > maxTokens && hunkIds.length > 0) flush();
      for (const ph of file.hunks) addHunk(dir, ph);
    } else {
      for (const ph of file.hunks) addHunk(dir, ph);
    }
  };

  for (const group of groups) {
    if (group.tokens <= maxTokens) {
      if (tokens + group.tokens > maxTokens && hunkIds.length > 0) flush();
      for (const file of group.files) for (const ph of file.hunks) addHunk(group.dir, ph);
    } else {
      for (const file of group.files) addFile(group.dir, file);
    }
  }
  flush();
  return batches;
}
