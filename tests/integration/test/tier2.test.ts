import { createGitHubClient, type IssueComment } from "@open-changestack/action/github-client";
import { type PublisherDeps, publishArtifact } from "@open-changestack/action/publisher";
import { analyze } from "@open-changestack/analyzer";
import {
  decodeArtifact,
  encodeArtifact,
  extractEnvelopeFromMarkdown,
  type FileContentReader,
  fitsInline,
  type Logger,
  parseUnifiedDiff,
} from "@open-changestack/schema";
import { createFakeGitHub, createFakeLlm, makeLargeDiff } from "@open-changestack/test-support";
import { describe, expect, test } from "vitest";
import { GRAMMARS_DIR } from "./helpers.ts";

const silentLogger: Logger = { info() {}, warn() {}, debug() {} };
const nullReader: FileContentReader = {
  async read() {
    return null;
  },
};

describe("tier 2 (map-reduce + git-ref)", () => {
  test("a large diff forces map-reduce and a git-ref pointer that decodes", async () => {
    const diffText = makeLargeDiff({ files: 200, hunksPerFile: 40, linesPerHunk: 2, seed: 7 });
    const diff = await parseUnifiedDiff(diffText, { isLinguistGenerated: () => false });
    expect(diff.manifest.size).toBe(8000);

    const firstId = [...diff.manifest.keys()][0] as string;
    const combined = JSON.stringify({
      overview: {
        headline: "Large generated change",
        narrative: "Many small edits across generated files.",
        risk_level: "low",
        affected_modules: [],
        breaking_risks: [],
      },
      cohorts: [{ id: "cohort-gen", order: 1, title: "Generated", intent: "Bulk edits" }],
      layers: [
        {
          id: "llm-bulk",
          cohort_id: "cohort-gen",
          order: 1,
          title: "Bulk edits",
          rationale: "One representative hunk.",
          risk: "low",
          diagram: null,
          hunks: [{ hunk_id: firstId, note: null, focus_lines: null }],
        },
      ],
      findings: [],
      hunk_summaries: [{ hunk_id: firstId, summary: "Backfilled bulk note.", complexity: "medium", concern: "bulk" }],
    });
    const fakeLlm = createFakeLlm({ responses: Array.from({ length: 120 }, () => combined) });

    const analysis = await analyze({
      diff,
      snapshot: {
        repo: "acme/big",
        prNumber: 7,
        baseSha: "b".repeat(40),
        headSha: "a".repeat(40),
        generatorVersion: "1.0.0",
        generatedAt: "2026-01-01T00:00:00.000Z",
      },
      contents: nullReader,
      callers: null,
      llm: { provider: "openai-compatible", model: "fake-model", apiKey: "test-key", baseUrl: "http://llm.test/v1" },
      grammarsDir: GRAMMARS_DIR,
      fetchImpl: fakeLlm.fetch,
    });

    expect(analysis.mode).toBe("map-reduce");
    expect(analysis.llmCalls).toBeGreaterThan(1);

    const userOf = (req: (typeof fakeLlm.requests)[number]): string =>
      String((req.body as { messages?: Array<{ content?: string }> }).messages?.[1]?.content ?? "");
    const mapRequests = fakeLlm.requests.filter((r) => !userOf(r).includes("<map_summaries>"));
    const reduceRequests = fakeLlm.requests.filter((r) => userOf(r).includes("<map_summaries>"));
    expect(reduceRequests).toHaveLength(1);
    expect(analysis.llmCalls).toBe(mapRequests.length + 1);
    for (const req of mapRequests) {
      const registry = (userOf(req).split("<hunk_registry>\n")[1] ?? "").split("\n</hunk_registry>")[0] ?? "";
      const rows = registry.split("\n").filter((l) => l.trim() !== "");
      expect(rows.length).toBeLessThanOrEqual(120);
    }

    const bulk = analysis.artifact.layers.find((l) => l.id === "llm-bulk");
    const bulkRef = bulk?.hunks.find((h) => h.hunk_id === firstId);
    expect(bulkRef?.note).toBe("Backfilled bulk note.");
    expect(bulkRef?.complexity).toBe("medium");
    expect(analysis.report.backfilledNoteHunkIds).toContain(firstId);

    const enc = await encodeArtifact(analysis.artifact);
    expect(fitsInline(enc.data)).toBe(false);

    const fakeGitHub = createFakeGitHub({ owner: "acme", repo: "big", pulls: {} });
    const gh = createGitHubClient({
      token: "token",
      apiUrl: "http://github.test",
      owner: "acme",
      repo: "big",
      fetchImpl: fakeGitHub.fetch,
    });
    const deps: PublisherDeps = { gh, logger: silentLogger, serverUrl: "https://github.com" };

    const outcome = await publishArtifact(deps, { prNumber: 7, artifact: analysis.artifact, storageMode: "auto" });
    expect(outcome.tier).toBe("git-ref");
    expect(outcome.ref).not.toBeNull();

    const writes = fakeGitHub.state.requests.filter((r) => r.method === "POST").map((r) => r.path);
    const blobIdx = writes.findIndex((p) => p.endsWith("/git/blobs"));
    const treeIdx = writes.findIndex((p) => p.endsWith("/git/trees"));
    const commitIdx = writes.findIndex((p) => p.endsWith("/git/commits"));
    const refIdx = writes.findIndex((p) => p.endsWith("/git/refs"));
    const commentIdx = writes.findIndex((p) => p.endsWith("/issues/7/comments"));
    expect(blobIdx).toBeGreaterThanOrEqual(0);
    expect(blobIdx).toBeLessThan(treeIdx);
    expect(treeIdx).toBeLessThan(commitIdx);
    expect(commitIdx).toBeLessThan(refIdx);
    expect(refIdx).toBeLessThan(commentIdx);

    expect(fakeGitHub.state.blobs.size).toBe(1);
    expect(fakeGitHub.state.trees.size).toBe(1);
    expect(fakeGitHub.state.commits.size).toBe(1);
    expect(fakeGitHub.state.refs.size).toBe(1);

    const comment = fakeGitHub.state.comments.get(7)?.[0] as IssueComment;
    const envelope = extractEnvelopeFromMarkdown(comment.body);
    expect(envelope).not.toBeNull();
    if (envelope === null || envelope.mode !== "git-ref") throw new Error("expected git-ref envelope");

    const blobData = fakeGitHub.state.blobs.get(envelope.blob_sha);
    expect(blobData).toBeDefined();
    const decoded = await decodeArtifact(blobData as string);
    expect(decoded.schema_version).toBe("1.0");
    expect(decoded.snapshot.pr_number).toBe(7);

    const allRefIds = new Set<string>();
    for (const layer of decoded.layers) for (const h of layer.hunks) allRefIds.add(h.hunk_id);
    for (const id of diff.manifest.keys()) expect(allRefIds.has(id)).toBe(true);
  }, 180_000);
});
