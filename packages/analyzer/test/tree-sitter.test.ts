import { describe, expect, test } from "vitest";
import { extractRelativeImports, resolveImport } from "../src/ast/imports.ts";
import type { GrammarId } from "../src/ast/languages.ts";
import { grammarForPath } from "../src/ast/languages.ts";
import { extractTopLevelSymbols } from "../src/ast/symbols.ts";
import { parseRoot } from "./helpers.ts";

const SNIPPETS: Record<GrammarId, string> = {
  typescript: "export function foo(a: number) { return a; }\nexport class Bar { m() { return 1; } }\n",
  tsx: "export const App = () => <div>hi</div>;\nexport function Btn() { return <button />; }\n",
  javascript: "export function foo(a) { return a; }\nexport class Bar { m() { return 1; } }\n",
  python: "def foo(a):\n    return a\nclass Bar:\n    def m(self):\n        return 1\n",
  go: "package main\nfunc Foo() int { return 1 }\ntype Bar struct { A int }\n",
  rust: "pub fn foo() -> i32 { 1 }\npub struct Bar { a: i32 }\n",
  java: "public class Bar {\n  public int m() { return 1; }\n}\n",
  c_sharp: "namespace N {\n  public class Bar {\n    public int M() { return 1; }\n  }\n}\n",
  ruby: "def foo\n  1\nend\nclass Bar\n  def m\n    1\n  end\nend\n",
};

const ALL_GRAMMARS = Object.keys(SNIPPETS) as GrammarId[];

describe("tree-sitter runtime", () => {
  test("all 9 grammars load and parse", async () => {
    expect(ALL_GRAMMARS).toHaveLength(9);
    for (const grammar of ALL_GRAMMARS) {
      const root = await parseRoot(grammar, SNIPPETS[grammar]);
      expect(root.hasError).toBe(false);
      expect(root.childCount).toBeGreaterThan(0);
    }
  });

  test("symbols are 1-indexed and include nested methods", async () => {
    const root = await parseRoot("typescript", SNIPPETS.typescript);
    const symbols = extractTopLevelSymbols("typescript", root);
    const foo = symbols.find((s) => s.name === "foo");
    expect(foo).toBeDefined();
    expect(foo?.startLine).toBe(1);
    expect(foo?.exported).toBe(true);
    const names = symbols.map((s) => s.name);
    expect(names).toContain("Bar");
    expect(names).toContain("m");
  });

  test("Go marks uppercase names exported and lowercase unexported", async () => {
    const root = await parseRoot("go", "package main\nfunc Foo() {}\nfunc bar() {}\n");
    const symbols = extractTopLevelSymbols("go", root);
    expect(symbols.find((s) => s.name === "Foo")?.exported).toBe(true);
    expect(symbols.find((s) => s.name === "bar")?.exported).toBe(false);
  });

  test("Rust pub visibility marks exported", async () => {
    const root = await parseRoot("rust", "pub fn a() {}\nfn b() {}\n");
    const symbols = extractTopLevelSymbols("rust", root);
    expect(symbols.find((s) => s.name === "a")?.exported).toBe(true);
    expect(symbols.find((s) => s.name === "b")?.exported).toBe(false);
  });

  test("Python leading underscore is unexported", async () => {
    const root = await parseRoot("python", "def pub():\n    pass\ndef _priv():\n    pass\n");
    const symbols = extractTopLevelSymbols("python", root);
    expect(symbols.find((s) => s.name === "pub")?.exported).toBe(true);
    expect(symbols.find((s) => s.name === "_priv")?.exported).toBe(false);
  });

  test("relative imports extracted for TS/JS, Python and Ruby; none for Go", async () => {
    const ts = await parseRoot(
      "typescript",
      'import { x } from "./a.ts";\nimport y from "pkg";\nexport { z } from "../b.ts";\nconst r = require("./c");\n',
    );
    expect(extractRelativeImports("typescript", ts).sort()).toEqual(["../b.ts", "./a.ts", "./c"]);

    const py = await parseRoot("python", "from .mod import x\nfrom ..pkg.sub import y\nimport os\n");
    expect(extractRelativeImports("python", py)).toEqual(["./mod", "../pkg/sub"]);

    const rb = await parseRoot("ruby", 'require_relative "helper"\nrequire "json"\n');
    expect(extractRelativeImports("ruby", rb)).toEqual(["./helper"]);

    const go = await parseRoot("go", 'package main\nimport "fmt"\n');
    expect(extractRelativeImports("go", go)).toEqual([]);
  });
});

describe("resolveImport", () => {
  test("Ruby require_relative resolves to a changed .rb file (AA50)", () => {
    expect(resolveImport("lib/a.rb", "./b", new Set(["lib/b.rb"]))).toBe("lib/b.rb");
  });

  test("TS and Python suffixes still resolve", () => {
    expect(resolveImport("src/a.ts", "./b", new Set(["src/b.ts"]))).toBe("src/b.ts");
    expect(resolveImport("pkg/a.py", "./b", new Set(["pkg/b.py"]))).toBe("pkg/b.py");
  });
});

describe("grammarForPath", () => {
  test("maps extensions to grammar ids", () => {
    expect(grammarForPath("a.ts")).toBe("typescript");
    expect(grammarForPath("a.mts")).toBe("typescript");
    expect(grammarForPath("a.tsx")).toBe("tsx");
    expect(grammarForPath("a.jsx")).toBe("javascript");
    expect(grammarForPath("a.py")).toBe("python");
    expect(grammarForPath("a.go")).toBe("go");
    expect(grammarForPath("a.rs")).toBe("rust");
    expect(grammarForPath("a.java")).toBe("java");
    expect(grammarForPath("a.cs")).toBe("c_sharp");
    expect(grammarForPath("a.rb")).toBe("ruby");
    expect(grammarForPath("a.txt")).toBeNull();
    expect(grammarForPath("Makefile")).toBeNull();
  });
});
