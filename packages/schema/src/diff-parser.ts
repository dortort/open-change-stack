import { LOCKFILE_BASENAMES, MINIFIED_SUFFIXES } from "./constants.ts";
import { computeHunkId, type HunkCoords } from "./hunk-id.ts";

export type FileStatus = "added" | "deleted" | "modified" | "renamed" | "copied";
export type LineKind = "context" | "add" | "del";

export interface ParsedLine {
  kind: LineKind;
  content: string;
  oldLine: number | null;
  newLine: number | null;
  position: number;
  noNewlineAtEof: boolean;
}

export interface ParsedHunk {
  id: string;
  path: string;
  oldPath: string | null;
  coords: HunkCoords;
  header: string;
  section: string;
  oldLine: number;
  newLine: number;
  diffPosition: number;
  lines: ParsedLine[];
  additions: number;
  deletions: number;
  content: string;
  isGenerated: boolean;
  fileIndex: number;
  hunkIndex: number;
}

export interface ParsedDiffFile {
  path: string;
  oldPath: string | null;
  status: FileStatus;
  oldMode: string | null;
  newMode: string | null;
  similarity: number | null;
  isBinary: boolean;
  isLockfile: boolean;
  isGenerated: boolean;
  generatedReason: "lockfile" | "minified" | "linguist" | null;
  additions: number;
  deletions: number;
  hunks: ParsedHunk[];
}

export type DiffManifest = ReadonlyMap<string, ParsedHunk>;

export interface ParsedDiff {
  files: ParsedDiffFile[];
  manifest: DiffManifest;
  warnings: string[];
}

export interface ParseOptions {
  isLinguistGenerated?: (path: string) => boolean;
}

export class DiffParseError extends Error {
  readonly line: number;
  readonly code: "TRUNCATED" | "BAD_HEADER" | "DUPLICATE_HUNK_ID";
  constructor(code: DiffParseError["code"], message: string, line: number) {
    super(message);
    this.name = "DiffParseError";
    this.code = code;
    this.line = line;
  }
}

function basename(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

export function classifyGenerated(
  path: string,
  isLinguistGenerated?: (p: string) => boolean,
): ParsedDiffFile["generatedReason"] {
  const base = basename(path);
  if ((LOCKFILE_BASENAMES as readonly string[]).includes(base)) return "lockfile";
  if (MINIFIED_SUFFIXES.some((suffix) => base.endsWith(suffix))) return "minified";
  if (isLinguistGenerated?.(path)) return "linguist";
  return null;
}

export function unquoteGitPath(raw: string): string {
  let s = raw;
  if (s.startsWith('"')) s = s.slice(1);
  if (s.endsWith('"')) s = s.slice(0, -1);
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string;
    if (ch !== "\\") {
      const cp = s.codePointAt(i) as number;
      if (cp < 0x80) {
        bytes.push(cp);
      } else {
        for (const b of encoder.encode(String.fromCodePoint(cp))) bytes.push(b);
      }
      if (cp > 0xffff) i++;
      continue;
    }
    i++;
    const e = s[i];
    switch (e) {
      case "a":
        bytes.push(7);
        break;
      case "b":
        bytes.push(8);
        break;
      case "t":
        bytes.push(9);
        break;
      case "n":
        bytes.push(10);
        break;
      case "v":
        bytes.push(11);
        break;
      case "f":
        bytes.push(12);
        break;
      case "r":
        bytes.push(13);
        break;
      case '"':
        bytes.push(34);
        break;
      case "\\":
        bytes.push(92);
        break;
      default: {
        if (e !== undefined && e >= "0" && e <= "7") {
          let oct = e;
          while (oct.length < 3) {
            const next = s[i + 1];
            if (next === undefined || next < "0" || next > "7") break;
            i++;
            oct += next;
          }
          bytes.push(Number.parseInt(oct, 8) & 0xff);
        } else if (e !== undefined) {
          bytes.push(e.charCodeAt(0));
        }
      }
    }
  }
  return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
}

function cleanPathToken(token: string): string | null {
  let t = token;
  if (t.startsWith('"')) {
    t = unquoteGitPath(t);
  } else if (t.endsWith("\t")) {
    t = t.slice(0, -1);
  }
  if (t === "/dev/null") return null;
  if (t.startsWith("a/") || t.startsWith("b/")) t = t.slice(2);
  return t;
}

function splitDiffGitLine(rest: string): { a: string | null; b: string | null } {
  if (rest.startsWith('"')) {
    const parts: string[] = [];
    let i = 0;
    while (i < rest.length && parts.length < 2) {
      if (rest[i] === '"') {
        let j = i + 1;
        while (j < rest.length) {
          if (rest[j] === "\\") {
            j += 2;
            continue;
          }
          if (rest[j] === '"') break;
          j++;
        }
        parts.push(rest.slice(i, j + 1));
        i = j + 1;
      } else {
        i++;
      }
    }
    return { a: parts[0] ? cleanPathToken(parts[0]) : null, b: parts[1] ? cleanPathToken(parts[1]) : null };
  }
  const indices: number[] = [];
  let idx = rest.indexOf(" b/");
  while (idx !== -1) {
    indices.push(idx);
    idx = rest.indexOf(" b/", idx + 1);
  }
  if (indices.length === 0) return { a: null, b: null };
  for (const i of indices) {
    const aPart = rest.slice(0, i);
    const bPart = rest.slice(i + 1);
    if (aPart.startsWith("a/") && bPart.startsWith("b/") && aPart.slice(2) === bPart.slice(2)) {
      return { a: aPart.slice(2), b: bPart.slice(2) };
    }
  }
  const last = indices[indices.length - 1] as number;
  const aPart = rest.slice(0, last);
  const bPart = rest.slice(last + 1);
  return {
    a: aPart.startsWith("a/") ? aPart.slice(2) : aPart,
    b: bPart.startsWith("b/") ? bPart.slice(2) : bPart,
  };
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

export async function parseUnifiedDiff(text: string, options?: ParseOptions): Promise<ParsedDiff> {
  const lines = text.split("\n");
  const files: ParsedDiffFile[] = [];
  const manifest = new Map<string, ParsedHunk>();
  const warnings: string[] = [];
  const isLinguistGenerated = options?.isLinguistGenerated;

  let i = 0;
  let fileIndex = -1;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (!line.startsWith("diff --git ")) {
      i++;
      continue;
    }
    fileIndex++;
    const diffGit = splitDiffGitLine(line.slice("diff --git ".length));
    i++;

    let oldMode: string | null = null;
    let newMode: string | null = null;
    let similarity: number | null = null;
    let isAdd = false;
    let isDelete = false;
    let isRename = false;
    let isCopy = false;
    let isBinary = false;
    let minusPath: string | null = null;
    let plusPath: string | null = null;
    let renameFrom: string | null = null;
    let renameTo: string | null = null;
    let copyFrom: string | null = null;
    let copyTo: string | null = null;
    let minusSeen = false;
    let plusSeen = false;

    while (i < lines.length) {
      const l = lines[i] as string;
      if (l.startsWith("@@ ") || l.startsWith("diff --git ")) break;
      if (l.startsWith("old mode ")) oldMode = l.slice("old mode ".length).trim();
      else if (l.startsWith("new mode ")) newMode = l.slice("new mode ".length).trim();
      else if (l.startsWith("new file mode ")) {
        newMode = l.slice("new file mode ".length).trim();
        isAdd = true;
      } else if (l.startsWith("deleted file mode ")) {
        oldMode = l.slice("deleted file mode ".length).trim();
        isDelete = true;
      } else if (l.startsWith("similarity index ")) {
        const m = l.match(/(\d+)%/);
        similarity = m ? Number.parseInt(m[1] as string, 10) : null;
      } else if (l.startsWith("rename from ")) {
        renameFrom = l.slice("rename from ".length);
        isRename = true;
      } else if (l.startsWith("rename to ")) {
        renameTo = l.slice("rename to ".length);
        isRename = true;
      } else if (l.startsWith("copy from ")) {
        copyFrom = l.slice("copy from ".length);
        isCopy = true;
      } else if (l.startsWith("copy to ")) {
        copyTo = l.slice("copy to ".length);
        isCopy = true;
      } else if (l.startsWith("--- ")) {
        minusSeen = true;
        minusPath = cleanPathToken(l.slice(4));
      } else if (l.startsWith("+++ ")) {
        plusSeen = true;
        plusPath = cleanPathToken(l.slice(4));
      } else if (l.startsWith("Binary files ") && l.endsWith(" differ")) {
        isBinary = true;
      } else if (l === "GIT binary patch") {
        isBinary = true;
      }
      i++;
    }

    if (minusSeen && minusPath === null) isAdd = true;
    if (plusSeen && plusPath === null) isDelete = true;

    const postImage =
      plusPath ??
      (renameTo !== null ? maybeUnquote(renameTo) : null) ??
      (copyTo !== null ? maybeUnquote(copyTo) : null) ??
      diffGit.b;
    const preImage =
      minusPath ??
      (renameFrom !== null ? maybeUnquote(renameFrom) : null) ??
      (copyFrom !== null ? maybeUnquote(copyFrom) : null) ??
      diffGit.a;

    let status: FileStatus;
    if (isRename) status = "renamed";
    else if (isCopy) status = "copied";
    else if (isAdd) status = "added";
    else if (isDelete) status = "deleted";
    else status = "modified";

    const path = (status === "deleted" ? preImage : postImage) ?? preImage ?? postImage ?? "";
    const oldPath = status === "renamed" || status === "copied" ? preImage : null;

    const generatedReason = classifyGenerated(path, isLinguistGenerated);
    const isLockfile = (LOCKFILE_BASENAMES as readonly string[]).includes(basename(path));
    const isGenerated = generatedReason !== null;

    const file: ParsedDiffFile = {
      path,
      oldPath,
      status,
      oldMode,
      newMode,
      similarity,
      isBinary,
      isLockfile,
      isGenerated,
      generatedReason,
      additions: 0,
      deletions: 0,
      hunks: [],
    };

    let hunkIndex = 0;
    let filePos = 0;
    let firstHunk = true;
    while (i < lines.length && HUNK_HEADER_RE.test(lines[i] as string)) {
      const headerLine = lines[i] as string;
      const m = headerLine.match(HUNK_HEADER_RE) as RegExpMatchArray;
      const oldStart = Number.parseInt(m[1] as string, 10);
      const oldLines = m[2] === undefined ? 1 : Number.parseInt(m[2], 10);
      const newStart = Number.parseInt(m[3] as string, 10);
      const newLines = m[4] === undefined ? 1 : Number.parseInt(m[4], 10);
      const section = (m[5] ?? "").trim();
      const startLineNumber = i;
      i++;

      const coords: HunkCoords = { path, oldStart, oldLines, newStart, newLines };
      const parsedLines: ParsedLine[] = [];
      const rawLines: string[] = [headerLine];
      let oldCursor = oldStart;
      let newCursor = newStart;
      let oldSeen = 0;
      let newSeen = 0;
      let additions = 0;
      let deletions = 0;
      let lastLine: ParsedLine | null = null;

      if (firstHunk) {
        firstHunk = false;
      } else {
        filePos++;
      }
      const diffPosition = filePos;

      while (i < lines.length) {
        const bl = lines[i] as string;
        if (bl.startsWith("\\")) {
          if (lastLine) lastLine.noNewlineAtEof = true;
          rawLines.push(bl);
          i++;
          continue;
        }
        if (oldSeen === oldLines && newSeen === newLines) break;
        const marker = bl[0];
        if (marker === " ") {
          filePos++;
          const pl: ParsedLine = {
            kind: "context",
            content: bl.slice(1),
            oldLine: oldCursor,
            newLine: newCursor,
            position: filePos,
            noNewlineAtEof: false,
          };
          oldCursor++;
          newCursor++;
          oldSeen++;
          newSeen++;
          parsedLines.push(pl);
          lastLine = pl;
          rawLines.push(bl);
          i++;
        } else if (marker === "+") {
          filePos++;
          const pl: ParsedLine = {
            kind: "add",
            content: bl.slice(1),
            oldLine: null,
            newLine: newCursor,
            position: filePos,
            noNewlineAtEof: false,
          };
          newCursor++;
          newSeen++;
          additions++;
          parsedLines.push(pl);
          lastLine = pl;
          rawLines.push(bl);
          i++;
        } else if (marker === "-") {
          filePos++;
          const pl: ParsedLine = {
            kind: "del",
            content: bl.slice(1),
            oldLine: oldCursor,
            newLine: null,
            position: filePos,
            noNewlineAtEof: false,
          };
          oldCursor++;
          oldSeen++;
          deletions++;
          parsedLines.push(pl);
          lastLine = pl;
          rawLines.push(bl);
          i++;
        } else {
          break;
        }
      }

      if (oldSeen !== oldLines || newSeen !== newLines) {
        throw new DiffParseError(
          "TRUNCATED",
          `Hunk body ended before its counts were reached (expected ${oldLines} old / ${newLines} new lines)`,
          startLineNumber + 1,
        );
      }

      const id = await computeHunkId(coords);
      const hunk: ParsedHunk = {
        id,
        path,
        oldPath,
        coords,
        header: headerLine,
        section,
        oldLine: oldStart,
        newLine: newStart,
        diffPosition,
        lines: parsedLines,
        additions,
        deletions,
        content: rawLines.join("\n"),
        isGenerated,
        fileIndex,
        hunkIndex,
      };
      hunkIndex++;
      file.additions += additions;
      file.deletions += deletions;
      file.hunks.push(hunk);

      const existing = manifest.get(id);
      if (existing) {
        throw new DiffParseError(
          "DUPLICATE_HUNK_ID",
          `Duplicate hunk id ${id}: "${existing.path}" ${existing.header} and "${path}" ${headerLine}`,
          startLineNumber + 1,
        );
      }
      manifest.set(id, hunk);
    }

    files.push(file);
  }

  return { files, manifest, warnings };
}

function maybeUnquote(token: string): string {
  return token.startsWith('"') ? unquoteGitPath(token) : token;
}
