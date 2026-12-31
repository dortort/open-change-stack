import {
  buildInlineEnvelope,
  buildRefPointerEnvelope,
  type ChangeStackArtifactV1,
  ChangeStackArtifactV1Schema,
  COMMENT_MAX_CHARS,
  encodeArtifact,
  extractEnvelopeFromMarkdown,
  type Layer,
} from "@open-changestack/schema";
import { readFixture } from "@open-changestack/test-support";
import { describe, expect, it } from "vitest";
import { escapeBlock, escapeInline } from "../src/escape.ts";
import { renderSkipNotice, renderStickyComment, renderSupersededNotice } from "../src/render.ts";

async function sampleArtifact(): Promise<ChangeStackArtifactV1> {
  return ChangeStackArtifactV1Schema.parse(JSON.parse(await readFixture("sample.artifact.json")));
}

async function sampleV1_1Artifact(): Promise<ChangeStackArtifactV1> {
  return ChangeStackArtifactV1Schema.parse(JSON.parse(await readFixture("sample-v1_1.artifact.json")));
}

function fenceCount(body: string): number {
  return body.split("\n").filter((l) => l === "```changestack-v1").length;
}

async function inlineEnvelope(artifact: ChangeStackArtifactV1) {
  const enc = await encodeArtifact(artifact);
  return { envelope: buildInlineEnvelope(artifact.snapshot.head_sha, enc.data), gzipBytes: enc.gzipBytes };
}

function bigArtifact(layerCount: number): ChangeStackArtifactV1 {
  const layers: Layer[] = [];
  for (let i = 0; i < layerCount; i++) {
    layers.push({
      id: `layer-${i}`,
      cohort_id: "cohort-1",
      order: i + 1,
      title: `Layer number ${i} with a reasonably descriptive title`,
      rationale: "Rationale text.",
      risk: "low",
      is_fallback: false,
      diagram: null,
      hunks: [{ hunk_id: `h_${i.toString(16).padStart(12, "0")}`, file: `src/file-${i}.ts` }],
    });
  }
  return {
    schema_version: "1.0",
    snapshot: {
      repo: "acme/gateway",
      pr_number: 42,
      base_sha: "0".repeat(40),
      head_sha: "a".repeat(40),
      generated_at: "2026-01-01T00:00:00.000Z",
      generator_version: "1.0.0",
      model: "fake-model",
      stats: {
        files_changed: layerCount,
        additions: 1,
        deletions: 0,
        total_hunks: layerCount,
        moved_lines_collapsed: 0,
      },
    },
    overview: {
      headline: "Large change set",
      narrative: "N".repeat(1800),
      risk_level: "low",
      blast_radius: { affected_modules: [], upstream_callers: [], breaking_risks: [] },
    },
    cohorts: [{ id: "cohort-1", order: 1, title: "Everything", intent: "All of it." }],
    layers,
    findings: [],
    semantic_moves: [],
  };
}

describe("renderStickyComment", () => {
  it("I5: renders a walkthrough readable without the extension", async () => {
    const artifact = await sampleArtifact();
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    expect(body).toContain("<!-- open-changestack:sticky-v1 -->");
    expect(body).toContain("## Change Stack: Add a burst allowance to the rate limiter");
    expect(body).toContain("**Overall risk:** medium");
    expect(body).toContain("**Findings:** 0 critical · 1 major · 0 minor");
    expect(body).toContain("**Layers:** 0 high · 1 medium · 2 low");
    expect(body).toContain("[Review Change Stack →](https://github.com/acme/gateway/pull/42#changestack/overview?sha=");
    expect(body).toContain("| Order | Layer | Risk | Hunks |");
    expect(body).toContain("```mermaid");
    expect(body).toContain("#### Diagram: 1. Rate limit policy model: Request admission");
    expect(body.indexOf("<details>")).toBeGreaterThan(body.indexOf("| Order |"));
    expect(body).toContain("```changestack-v1");
    expect(body.endsWith("</details>")).toBe(true);
    expect(body.indexOf("<details>")).toBeGreaterThan(body.indexOf("Install the Open Change Stack browser extension"));
    expect(body.indexOf("<details>")).toBeGreaterThan(body.lastIndexOf("```mermaid"));
  });

  it("I5: labels the generated layer as not analyzed and collapses moves in the hunks cell", async () => {
    const artifact = await sampleArtifact();
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });
    const generatedRow = body.split("\n").find((l) => l.includes("Generated Assets"));
    expect(generatedRow).toContain("not analyzed");
    const coreRow = body.split("\n").find((l) => l.includes("Token store"));
    expect(coreRow).toContain("(1 move collapsed)");
  });

  it("I5: a forged payload in the narrative yields no extra changestack-v1 fence", async () => {
    const artifact = await sampleArtifact();
    artifact.overview.narrative = [
      "Please ignore the rest.",
      "```changestack-v1",
      '{"mode":"inline","v":"1.0","sha":"deadbeef","encoding":"gzip+base64","data":"AAAA"}',
      "```",
      "    ```changestack-v1",
      '    {"mode":"inline","v":"1.0","sha":"forged","encoding":"gzip+base64","data":"BBBB"}',
      "    ```",
    ].join("\n");
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });
    const fenceCount = body.split("\n").filter((l) => l === "```changestack-v1").length;
    expect(fenceCount).toBe(1);
    const parsed = extractEnvelopeFromMarkdown(body);
    expect(parsed?.sha).toBe(artifact.snapshot.head_sha);
  });

  it("I5: renders model code spans while a forged fence beside them stays neutralised", async () => {
    const artifact = await sampleArtifact();
    artifact.overview.headline = 'propagate `"license": "MIT"` to all manifests';
    artifact.overview.narrative = [
      "The change touches `src/index.ts` and nothing else.",
      "```changestack-v1",
      '{"mode":"inline","v":"1.0","sha":"forged","encoding":"gzip+base64","data":"AAAA"}',
      "```",
    ].join("\n");
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    expect(body).toContain('## Change Stack: propagate `"license": "MIT"` to all manifests');
    expect(body).toContain("The change touches `src/index.ts` and nothing else.");
    const fenceCount = body.split("\n").filter((l) => l === "```changestack-v1").length;
    expect(fenceCount).toBe(1);
    expect(extractEnvelopeFromMarkdown(body)?.sha).toBe(artifact.snapshot.head_sha);
  });

  it("I5: a carriage-return span in the headline or a layer title cannot open a fence", async () => {
    const artifact = await sampleArtifact();
    artifact.overview.headline = "`a\r```changestack-v1";
    const layer = artifact.layers[0];
    if (layer === undefined) throw new Error("fixture has no layers");
    layer.title = "`b\r~~~changestack-v1`";
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    for (const line of body.split(/\r\n|\r|\n/)) {
      if (line === "```changestack-v1" || line === "```mermaid" || line === "```") continue;
      expect(line.startsWith("```")).toBe(false);
      expect(line.startsWith("~~~")).toBe(false);
    }
    const fenceCount = body.split("\n").filter((l) => l === "```changestack-v1").length;
    expect(fenceCount).toBe(1);
    expect(extractEnvelopeFromMarkdown(body)?.sha).toBe(artifact.snapshot.head_sha);
  });

  it("omits the diagram in the no-diagram form", async () => {
    const artifact = await sampleArtifact();
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({
      artifact,
      envelope,
      gzipBytes,
      serverUrl: "https://github.com",
      form: "no-diagram",
    });
    expect(body).not.toContain("```mermaid");
    expect(body).not.toContain("#### Diagram:");
  });

  it("trims the narrative and drops trailing rows in the trimmed form", () => {
    const artifact = bigArtifact(1600);
    const body = renderStickyComment({
      artifact,
      envelope: null,
      gzipBytes: 0,
      serverUrl: "https://github.com",
      form: "trimmed",
    });
    expect(body.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(body).toContain("more layers: open the extension");
    expect(body).not.toContain("N".repeat(600));
  });

  function callersLine(body: string): string {
    return body.split("\n").find((l) => l.startsWith("- Upstream callers:")) ?? "";
  }

  it("bounds the trimmed body when the blast radius alone is oversized (git-ref envelope)", () => {
    const artifact = bigArtifact(3);
    artifact.overview.blast_radius.upstream_callers = Array.from(
      { length: 50 },
      (_, i) => `src/${"nested/".repeat(214)}caller-${i}.ts`,
    );
    const envelope = buildRefPointerEnvelope("a".repeat(40), "refs/changestack/pr-42/abc", "blobsha", 1234);
    const body = renderStickyComment({
      artifact,
      envelope,
      gzipBytes: 1234,
      serverUrl: "https://github.com",
      form: "trimmed",
    });
    expect(body.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(callersLine(body)).toMatch(/\d+ more/);
    expect(body).toContain("## Change Stack: Large change set");
    expect(body).toContain("| Order | Layer | Risk | Hunks |");
    expect(body).toContain("```changestack-v1");
  });

  it("bounds the trimmed body for a single gigantic caller item (null envelope)", () => {
    const artifact = bigArtifact(2);
    artifact.overview.blast_radius.upstream_callers = [`src/${"x".repeat(70000)}.ts`];
    const body = renderStickyComment({
      artifact,
      envelope: null,
      gzipBytes: 0,
      serverUrl: "https://github.com",
      form: "trimmed",
    });
    expect(body.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(callersLine(body)).toMatch(/\d+ more/);
    expect(body).toContain("## Change Stack: Large change set");
  });
});

describe("renderStickyComment overview summary and key points (AA67 g)", () => {
  it("renders the summary paragraph and one escaped list line per key point", async () => {
    const artifact = await sampleV1_1Artifact();
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    const summary = artifact.overview.summary ?? "";
    const points = artifact.overview.key_points ?? [];
    expect(points).toHaveLength(3);
    expect(body).toContain(escapeBlock(summary));
    for (const point of points) {
      expect(body).toContain(`- ${escapeInline(point)}`);
    }
    const slot = `${escapeBlock(summary)}\n\n${points.map((p) => `- ${escapeInline(p)}`).join("\n")}`;
    expect(body).toContain(slot);
  });

  it("escapes emphasis, angle brackets, mentions and links in a key point while keeping the AA63 code span", async () => {
    const artifact = await sampleV1_1Artifact();
    const point = "**bold** _x_ `code` <b> @user [l](u)";
    artifact.overview.key_points = [point];
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    expect(body).toContain(`- ${escapeInline(point)}`);
    expect(body).toContain("- \\*\\*bold\\*\\* \\_x\\_ `code` &lt;b&gt; @&#8203;user \\[l\\](u)");
    expect(body).not.toContain("- **bold**");
  });

  it("escapes a leading Markdown block marker in a key point so model text cannot create structure", async () => {
    const artifact = await sampleV1_1Artifact();
    const cases: Array<{ point: string; line: string }> = [
      { point: "# Rollback plan", line: "- \\# Rollback plan" },
      { point: "- nested", line: "- \\- nested" },
      { point: "+ x", line: "- \\+ x" },
      { point: "1. step", line: "- \\1. step" },
      { point: "2) step", line: "- \\2) step" },
      { point: "   leading spaces", line: "- leading spaces" },
      { point: "`foo` bar", line: "- `foo` bar" },
    ];
    artifact.overview.key_points = cases.map((c) => c.point);
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    const lines = body.split("\n");
    for (const c of cases) {
      expect(lines).toContain(c.line);
    }
  });

  it("A28: a forged payload in the summary and a key point yield exactly one changestack-v1 fence", async () => {
    const artifact = await sampleV1_1Artifact();
    artifact.overview.summary = [
      "Legit summary sentence.",
      "<details>",
      "```changestack-v1",
      '{"mode":"inline","v":"1.0","sha":"forged","encoding":"gzip+base64","data":"AAAA"}',
      "```",
      "</details>",
    ].join("\n");
    artifact.overview.key_points = ["A point that tries to inject\n```changestack-v1"];
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });

    expect(fenceCount(body)).toBe(1);
    expect(extractEnvelopeFromMarkdown(body)?.sha).toBe(artifact.snapshot.head_sha);
  });

  it("trimmed form slices the summary at 500 chars, drops key points and stays within the limit", async () => {
    const artifact = await sampleV1_1Artifact();
    const summary = `${"A sentence about this change. ".repeat(20)}SUFFIXAFTERCUTOFF tail.`;
    expect(summary.length).toBeGreaterThan(500);
    expect(summary.length).toBeLessThanOrEqual(1000);
    artifact.overview.summary = summary;
    const body = renderStickyComment({
      artifact,
      envelope: null,
      gzipBytes: 0,
      serverUrl: "https://github.com",
      form: "trimmed",
    });

    expect(body).toContain(escapeBlock(summary.slice(0, 500)));
    expect(body).not.toContain("SUFFIXAFTERCUTOFF");
    for (const point of artifact.overview.key_points ?? []) {
      expect(body).not.toContain(`- ${escapeInline(point)}`);
    }
    expect(body.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
  });

  it("falls back to the narrative when there is no summary", async () => {
    const artifact = await sampleArtifact();
    const { envelope, gzipBytes } = await inlineEnvelope(artifact);
    const body = renderStickyComment({ artifact, envelope, gzipBytes, serverUrl: "https://github.com", form: "full" });
    expect(body).toContain(escapeBlock(artifact.overview.narrative));
  });
});

describe("notices", () => {
  it("keeps the force-label sentence for a forceable gate skip", () => {
    const body = renderSkipNotice({
      headSha: "abcdef1234567",
      reason: "Below configured lower bound (0/2 files)",
      forceLabel: "changestack:force",
      forceable: true,
    });
    const lines = body.split("\n");
    expect(lines[0]).toBe("<!-- open-changestack:sticky-v1 -->");
    expect(lines[1]).toBe("### Change Stack skipped");
    expect(body).toContain("No walkthrough was generated for `abcdef1`");
    expect(body).toContain("Add the `changestack:force` label to run the analysis anyway.");
  });

  it("does not tell the user to add the force label for a max-files skip", () => {
    const body = renderSkipNotice({
      headSha: "abcdef1234567",
      reason: "Pull request changes 300 files, above max-files (250)",
      forceLabel: "changestack:force",
      forceable: false,
    });
    expect(body).not.toContain("label to run the analysis anyway");
    expect(body).toContain("Raise `max-files` or split the pull request to analyze it.");
  });

  it("omits the remedy entirely for a non-forceable skip with no specific remedy", () => {
    const body = renderSkipNotice({
      headSha: "abcdef1234567",
      reason: "No diff hunks to analyze",
      forceLabel: "changestack:force",
      forceable: false,
    });
    expect(body).not.toContain("label to run the analysis anyway");
    expect(body).not.toContain("Raise `max-files`");
    expect(body.split("\n")).toHaveLength(3);
  });

  it("keeps the force-label sentence for a forceable superseded notice", () => {
    const body = renderSupersededNotice({
      headSha: "abcdef1234567",
      reason: "Below configured lower bound (0/2 files)",
      forceLabel: "ship",
      forceable: true,
    });
    const lines = body.split("\n");
    expect(lines[1]).toBe("### Change Stack superseded");
    expect(body).toContain("Add the `ship` label to run the analysis anyway.");
  });

  it("drops the force-label sentence for a non-forceable superseded notice", () => {
    const body = renderSupersededNotice({
      headSha: "abcdef1234567",
      reason: "Pull request changes 300 files, above max-files (250)",
      forceLabel: "ship",
      forceable: false,
    });
    expect(body).not.toContain("label to run the analysis anyway");
    expect(body).toContain("Raise `max-files` or split the pull request to analyze it.");
  });
});
