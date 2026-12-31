import type { LlmOutput, ParsedDiffFile, ParsedHunk, SemanticMove } from "@open-changestack/schema";
import { extractRelativeImports, resolveImport } from "./ast/imports.ts";
import { type GrammarId, grammarForPath } from "./ast/languages.ts";
import { detectMoves, moveCandidates } from "./ast/move-detector.ts";
import { kahnReadingOrder } from "./ast/reading-order.ts";
import { extractTopLevelSymbols, modifiedSymbols, type SymbolSpan } from "./ast/symbols.ts";
import { leafTokens } from "./ast/tokens.ts";
import { createTreeSitterRuntime, type SyntaxTreeHandle, type TreeSitterRuntime } from "./ast/tree-sitter.ts";
import { MAX_CALLER_SYMBOLS, MAX_UPSTREAM_CALLERS } from "./constants.ts";
import { buildPrompt, buildPromptHunk, type PromptContext, type PromptHunk } from "./llm/prompt.ts";
import { createProvider, LlmTransportError } from "./llm/providers.ts";
import { synthesize } from "./llm/synthesizer.ts";
import { mergeArtifact } from "./merge.ts";
import { type AnalyzeInput, type AnalyzeResult, AnalyzerError } from "./types.ts";
import { createMermaidEvaluator } from "./verifier/mermaid.ts";
import { verifyArtifact } from "./verifier.ts";

const GENERATED_ONLY_NARRATIVE =
  "This pull request only changes lockfiles or generated assets. They are listed in a single layer and were not analyzed by AI.";

const GENERATED_ONLY_OVERVIEW: LlmOutput["overview"] = {
  headline: "Lockfile and generated changes only",
  narrative: GENERATED_ONLY_NARRATIVE,
  summary: GENERATED_ONLY_NARRATIVE,
  risk_level: "low",
  affected_modules: [],
  breaking_risks: [],
};

function analyzableFilesOf(files: ParsedDiffFile[]): ParsedDiffFile[] {
  return files.filter((f) => !f.isGenerated && !f.isBinary);
}

export async function analyze(input: AnalyzeInput): Promise<AnalyzeResult> {
  const { diff, snapshot, contents, callers, llm, grammarsDir } = input;
  const logger = input.logger;
  const mermaid = await createMermaidEvaluator();

  const analyzableFiles = analyzableFilesOf(diff.files);
  const analyzableHunks: ParsedHunk[] = [];
  for (const file of analyzableFiles) analyzableHunks.push(...file.hunks);

  if (analyzableHunks.length === 0) {
    const emptyLlm: LlmOutput = { overview: GENERATED_ONLY_OVERVIEW, cohorts: [], layers: [], findings: [] };
    const candidate = mergeArtifact({
      llm: emptyLlm,
      diff,
      snapshot,
      model: "none",
      moves: [],
      upstreamCallers: [],
      hunkSummaries: [],
    });
    const { artifact, report } = await verifyArtifact(candidate, { diff, mermaid });
    return { artifact, report, mode: "none", llmCalls: 0, estimatedTokens: 0 };
  }

  let runtime: TreeSitterRuntime | null = null;
  try {
    runtime = await createTreeSitterRuntime(grammarsDir);
  } catch (err) {
    logger?.warn(
      `Stage B tree-sitter runtime unavailable: ${err instanceof Error ? err.message : String(err)}; continuing without AST analysis`,
    );
  }
  const handles: SyntaxTreeHandle[] = [];
  const rootCache = new Map<string, SyntaxTreeHandle | null>();

  const getRoot = async (path: string, side: "base" | "head", grammar: GrammarId): Promise<SyntaxTreeHandle | null> => {
    if (runtime === null) return null;
    const key = `${side}:${path}`;
    if (rootCache.has(key)) return rootCache.get(key) ?? null;
    let handle: SyntaxTreeHandle | null = null;
    try {
      const source = await contents.read(path, side);
      if (source !== null) {
        handle = await runtime.parse(grammar, source);
        if (handle !== null) handles.push(handle);
      }
    } catch (err) {
      logger?.warn(`Stage B failed to parse ${side} ${path}: ${err instanceof Error ? err.message : String(err)}`);
      handle = null;
    }
    rootCache.set(key, handle);
    return handle;
  };

  try {
    const baseSymbols = new Map<string, SymbolSpan[]>();
    const headSymbols = new Map<string, SymbolSpan[]>();
    const changedPaths = new Set<string>();
    for (const file of analyzableFiles) changedPaths.add(file.path);

    const tokensFor = async (c: {
      side: "del" | "add";
      path: string;
      startLine: number;
      endLine: number;
      hunkId: string;
      nonTriviaLines: number;
    }): Promise<string[] | null> => {
      const grammar = grammarForPath(c.path);
      if (grammar === null) return null;
      const handle = await getRoot(c.path, c.side === "del" ? "base" : "head", grammar);
      if (handle === null) return null;
      return leafTokens(grammar, handle.root, c.startLine, c.endLine);
    };

    let readingOrder = kahnReadingOrder([...changedPaths], []);
    let moves: SemanticMove[] = [];
    try {
      const edges: Array<[string, string]> = [];
      for (const file of analyzableFiles) {
        const grammar = grammarForPath(file.path);
        if (grammar === null) continue;
        const basePath = file.oldPath ?? file.path;
        const baseHandle = await getRoot(basePath, "base", grammar);
        const headHandle = await getRoot(file.path, "head", grammar);
        if (baseHandle !== null) baseSymbols.set(basePath, extractTopLevelSymbols(grammar, baseHandle.root));
        if (headHandle !== null) headSymbols.set(file.path, extractTopLevelSymbols(grammar, headHandle.root));
        const importRoot = headHandle ?? baseHandle;
        if (importRoot !== null) {
          for (const spec of extractRelativeImports(grammar, importRoot.root)) {
            const resolved = resolveImport(file.path, spec, changedPaths);
            if (resolved !== null) edges.push([file.path, resolved]);
          }
        }
      }
      readingOrder = kahnReadingOrder([...changedPaths], edges);
      moves = detectMoves(await moveCandidates(analyzableFiles, tokensFor));
    } catch (err) {
      logger?.warn(
        `Stage B analysis failed: ${err instanceof Error ? err.message : String(err)}; continuing without symbols or moves`,
      );
      baseSymbols.clear();
      headSymbols.clear();
      moves = [];
      readingOrder = kahnReadingOrder([...changedPaths], []);
    }

    const exportedNames = new Set<string>();
    const promptHunks: PromptHunk[] = [];
    const fileByHunkId = new Map<string, ParsedDiffFile>();
    for (const file of analyzableFiles) for (const hunk of file.hunks) fileByHunkId.set(hunk.id, file);

    for (const hunk of analyzableHunks) {
      const file = fileByHunkId.get(hunk.id) as ParsedDiffFile;
      const basePath = file.oldPath ?? file.path;
      const mods = modifiedSymbols(hunk, baseSymbols.get(basePath) ?? [], headSymbols.get(file.path) ?? []);
      for (const m of mods) if (m.exported && m.name.length >= 3) exportedNames.add(m.name);
      promptHunks.push(
        buildPromptHunk(
          hunk,
          file.status,
          file.oldPath,
          mods.map((m) => m.name),
          moves,
        ),
      );
    }

    let upstreamCallers: string[] = [];
    if (callers !== null && exportedNames.size > 0) {
      const names = [...exportedNames].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, MAX_CALLER_SYMBOLS);
      try {
        upstreamCallers = (await callers.find(names, [...changedPaths])).slice(0, MAX_UPSTREAM_CALLERS);
      } catch (err) {
        logger?.warn(
          `Stage B upstream caller lookup failed: ${err instanceof Error ? err.message : String(err)}; continuing with no callers`,
        );
        upstreamCallers = [];
      }
    }

    const ctx: PromptContext = {
      readingOrder,
      hunks: promptHunks,
      moves,
      pr: input.prContext ?? null,
    };

    if (llm.apiKey === "") throw new AnalyzerError("CONFIG", "llm-api-key is required when an LLM call is needed");

    const provider = createProvider(llm, input.fetchImpl);
    const estimatedTokens = buildPrompt(ctx).estimatedTokens;

    let synthResult: Awaited<ReturnType<typeof synthesize>>;
    try {
      synthResult = await synthesize(ctx, provider);
    } catch (err) {
      if (err instanceof LlmTransportError) {
        throw new AnalyzerError("LLM_TRANSPORT", err.message);
      }
      throw err;
    }
    for (const warning of synthResult.warnings) logger?.warn(warning);

    const candidate = mergeArtifact({
      llm: synthResult.output,
      diff,
      snapshot,
      model: llm.model,
      moves,
      upstreamCallers,
      hunkSummaries: synthResult.hunkSummaries,
    });
    const { artifact, report } = await verifyArtifact(candidate, { diff, mermaid });
    return { artifact, report, mode: synthResult.mode, llmCalls: synthResult.calls, estimatedTokens };
  } finally {
    for (const handle of handles) {
      try {
        handle.delete();
      } catch {
        // tree already freed
      }
    }
    runtime?.dispose();
  }
}
