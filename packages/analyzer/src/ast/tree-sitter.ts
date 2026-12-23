import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Language, type Node, Parser } from "web-tree-sitter";
import { GRAMMAR_FILES, type GrammarId } from "./languages.ts";

export interface SyntaxTreeHandle {
  root: Node;
  delete(): void;
}

export interface TreeSitterRuntime {
  parse(grammar: GrammarId, source: string): Promise<SyntaxTreeHandle | null>;
  dispose(): void;
}

let initPromise: Promise<void> | null = null;

function initParser(grammarsDir: string): Promise<void> {
  if (initPromise === null) {
    initPromise = Parser.init({ locateFile: (name: string) => join(grammarsDir, name) });
  }
  return initPromise;
}

export async function createTreeSitterRuntime(grammarsDir: string): Promise<TreeSitterRuntime> {
  await initParser(grammarsDir);
  const languages = new Map<GrammarId, Language>();
  const parser = new Parser();

  async function loadLanguage(grammar: GrammarId): Promise<Language> {
    const cached = languages.get(grammar);
    if (cached !== undefined) return cached;
    const bytes = await readFile(join(grammarsDir, GRAMMAR_FILES[grammar]));
    const language = await Language.load(bytes);
    languages.set(grammar, language);
    return language;
  }

  return {
    async parse(grammar: GrammarId, source: string): Promise<SyntaxTreeHandle | null> {
      const language = await loadLanguage(grammar);
      parser.setLanguage(language);
      const tree = parser.parse(source);
      if (tree === null) return null;
      return {
        root: tree.rootNode,
        delete: () => tree.delete(),
      };
    },
    dispose(): void {
      parser.delete();
    },
  };
}
