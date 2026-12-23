import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeHunkId, DiffParseError, type ParseOptions, parseUnifiedDiff, unquoteGitPath } from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const diffDir = join(here, "fixtures", "diffs");

function load(name: string): string {
  return readFileSync(join(diffDir, `${name}.diff`), "utf8");
}

function parse(name: string, options?: ParseOptions) {
  return parseUnifiedDiff(load(name), options);
}

describe("parseUnifiedDiff file classification", () => {
  it("parses a modified file", async () => {
    const { files, manifest } = await parse("modify");
    expect(files).toHaveLength(1);
    const file = files[0];
    expect(file?.status).toBe("modified");
    expect(file?.path).toBe("src/a.ts");
    expect(file?.hunks).toHaveLength(1);
    expect(file?.additions).toBe(1);
    expect(file?.deletions).toBe(1);
    expect(manifest.size).toBe(1);
  });

  it("parses an added file as 0,0 -> 1,N", async () => {
    const { files } = await parse("add");
    expect(files[0]?.status).toBe("added");
    expect(files[0]?.hunks[0]?.coords).toEqual({
      path: "src/new.ts",
      oldStart: 0,
      oldLines: 0,
      newStart: 1,
      newLines: 2,
    });
  });

  it("parses a deleted file as 1,N -> 0,0 keeping the pre-image path", async () => {
    const { files } = await parse("delete");
    expect(files[0]?.status).toBe("deleted");
    expect(files[0]?.path).toBe("src/gone.ts");
    expect(files[0]?.hunks[0]?.coords).toMatchObject({ oldStart: 1, oldLines: 2, newStart: 0, newLines: 0 });
  });

  it("parses a rename with edits", async () => {
    const { files } = await parse("rename-edit");
    expect(files[0]?.status).toBe("renamed");
    expect(files[0]?.path).toBe("src/new2.ts");
    expect(files[0]?.oldPath).toBe("src/old.ts");
    expect(files[0]?.similarity).toBe(80);
    expect(files[0]?.hunks).toHaveLength(1);
  });

  it("parses a pure rename with no hunks", async () => {
    const { files, manifest } = await parse("rename-pure");
    expect(files[0]?.status).toBe("renamed");
    expect(files[0]?.oldPath).toBe("src/a.ts");
    expect(files[0]?.path).toBe("src/b.ts");
    expect(files[0]?.hunks).toHaveLength(0);
    expect(manifest.size).toBe(0);
  });

  it("marks binary files and emits no hunks", async () => {
    const { files } = await parse("binary");
    expect(files[0]?.isBinary).toBe(true);
    expect(files[0]?.hunks).toHaveLength(0);
    expect(files[0]?.path).toBe("img.png");
  });

  it("parses a mode-only change with no hunks", async () => {
    const { files } = await parse("mode-only");
    expect(files[0]?.hunks).toHaveLength(0);
    expect(files[0]?.oldMode).toBe("100644");
    expect(files[0]?.newMode).toBe("100755");
  });
});

describe("parseUnifiedDiff line handling", () => {
  it("attaches no-newline markers to the preceding line", async () => {
    const { files } = await parse("no-newline");
    const lines = files[0]?.hunks[0]?.lines ?? [];
    const del = lines.find((l) => l.kind === "del");
    const add = lines.find((l) => l.kind === "add");
    expect(del?.noNewlineAtEof).toBe(true);
    expect(add?.noNewlineAtEof).toBe(true);
  });

  it("C-unquotes a UTF-8 path and reproduces its golden id", async () => {
    const { files } = await parse("quoted-unicode");
    expect(files[0]?.path).toBe("docs/café menu.md");
    expect(files[0]?.hunks[0]?.id).toBe("h_eaa14680a582");
  });

  it("C-unquotes a tab escape in a path", async () => {
    const { files } = await parse("quoted-tab");
    expect(files[0]?.path).toBe("weird\tname.txt");
  });

  it("keeps an unquoted backslash path byte for byte", async () => {
    const { files } = await parse("backslash-path");
    expect(files[0]?.path).toBe("we\\ird.txt");
  });

  it("stores an omitted count as an explicit 1", async () => {
    const { files } = await parse("omitted-counts");
    expect(files[0]?.hunks[0]?.coords).toMatchObject({ oldStart: 5, oldLines: 1, newStart: 5, newLines: 1 });
  });

  it("numbers positions continuously across multiple hunks", async () => {
    const { files } = await parse("multi-hunk-positions");
    const hunks = files[0]?.hunks ?? [];
    expect(hunks).toHaveLength(2);
    expect(hunks[0]?.diffPosition).toBe(0);
    expect(hunks[0]?.lines.map((l) => l.position)).toEqual([1, 2, 3, 4]);
    expect(hunks[1]?.diffPosition).toBe(5);
    expect(hunks[1]?.lines.map((l) => l.position)).toEqual([6, 7, 8, 9]);
  });

  it("keeps a trailing CR as part of line content", async () => {
    const { files } = await parse("crlf");
    const context = files[0]?.hunks[0]?.lines.find((l) => l.kind === "context");
    expect(context?.content).toBe("keep\r");
  });

  it("does not treat hunk body content that looks like a header as structure", async () => {
    const { files, manifest } = await parse("content-looks-like-header");
    expect(files).toHaveLength(1);
    expect(files[0]?.hunks).toHaveLength(1);
    expect(manifest.size).toBe(1);
    const added = files[0]?.hunks[0]?.lines.filter((l) => l.kind === "add").map((l) => l.content);
    expect(added).toEqual(["@@ -1 +1 @@", "diff --git a/x b/x"]);
  });
});

describe("unquoteGitPath code points", () => {
  it("keeps a literal non-BMP character alongside an escaped tab", () => {
    expect(unquoteGitPath('"a\\tb\u{1F600}.ts"')).toBe("a\tb\u{1F600}.ts");
  });

  it("decodes a literal non-BMP character mixed with octal-escaped UTF-8 bytes", () => {
    expect(unquoteGitPath('"\\360\\237\\230\\200X\u{1F600}"')).toBe("\u{1F600}X\u{1F600}");
  });

  it("does not corrupt a quoted non-BMP path or its hunk id when parsed", async () => {
    const path = "docs/tab\tand\u{1F600}.md";
    const diff = [
      'diff --git "a/docs/tab\\tand\u{1F600}.md" "b/docs/tab\\tand\u{1F600}.md"',
      "index 1111111..2222222 100644",
      '--- "a/docs/tab\\tand\u{1F600}.md"',
      '+++ "b/docs/tab\\tand\u{1F600}.md"',
      "@@ -1 +1,2 @@",
      " ctx",
      "+add",
      "",
    ].join("\n");
    const { files } = await parseUnifiedDiff(diff);
    expect(files[0]?.path).toBe(path);
    const hunk = files[0]?.hunks[0];
    expect(hunk?.id).toBe(await computeHunkId({ path, oldStart: 1, oldLines: 1, newStart: 1, newLines: 2 }));
  });
});

describe("generated classification", () => {
  it("flags lockfiles", async () => {
    const { files } = await parse("lockfile");
    expect(files[0]?.isLockfile).toBe(true);
    expect(files[0]?.isGenerated).toBe(true);
    expect(files[0]?.generatedReason).toBe("lockfile");
    expect(files[0]?.hunks[0]?.isGenerated).toBe(true);
  });

  it("flags minified bundles", async () => {
    const { files } = await parse("minified");
    expect(files[0]?.generatedReason).toBe("minified");
    expect(files[0]?.isGenerated).toBe(true);
  });

  it("flags linguist-generated paths through the hook", async () => {
    const { files } = await parse("modify", { isLinguistGenerated: (p) => p === "src/a.ts" });
    expect(files[0]?.generatedReason).toBe("linguist");
    expect(files[0]?.isGenerated).toBe(true);
    expect(files[0]?.hunks[0]?.isGenerated).toBe(true);
  });

  it("does not flag ordinary source", async () => {
    const { files } = await parse("modify");
    expect(files[0]?.isGenerated).toBe(false);
    expect(files[0]?.generatedReason).toBeNull();
  });
});

describe("failing closed", () => {
  it("throws TRUNCATED when a hunk body is short", async () => {
    const diff = `diff --git a/t.ts b/t.ts
--- a/t.ts
+++ b/t.ts
@@ -1,1 +1,3 @@
 ctx
`;
    await expect(parseUnifiedDiff(diff)).rejects.toSatisfy(
      (err: unknown) => err instanceof DiffParseError && err.code === "TRUNCATED",
    );
  });

  it("throws DUPLICATE_HUNK_ID when two hunks share path and coordinates (I1)", async () => {
    const diff = `diff --git a/d.ts b/d.ts
--- a/d.ts
+++ b/d.ts
@@ -1,1 +1,1 @@
-a
+b
@@ -1,1 +1,1 @@
-a
+b
`;
    await expect(parseUnifiedDiff(diff)).rejects.toSatisfy(
      (err: unknown) => err instanceof DiffParseError && err.code === "DUPLICATE_HUNK_ID",
    );
  });
});
