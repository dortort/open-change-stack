import {
  buildInlineEnvelope,
  type ChangeStackArtifactV1,
  ChangeStackArtifactV1Schema,
  decodeArtifact,
  encodeArtifact,
  extractEnvelopeFromMarkdown,
  type Layer,
  type Logger,
  STICKY_MARKER,
} from "@open-changestack/schema";
import { readFixture } from "@open-changestack/test-support";
import { createFakeGitHub, type FakeGitHubSeed, type IssueComment } from "@open-changestack/test-support/fake-github";
import { describe, expect, it } from "vitest";
import { createGitHubClient } from "../src/github-client.ts";
import {
  classifySticky,
  cleanupRefs,
  findStickyComment,
  leanArtifact,
  type PublisherDeps,
  publishArtifact,
  publishSkip,
  writeOrphanRef,
} from "../src/publisher.ts";
import { renderSkipNotice, renderStickyComment, renderSupersededNotice } from "../src/render.ts";

const PR = 42;
const HEAD = "a".repeat(40);

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randString(rng: () => number, n: number): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < n; i++) s += chars[Math.floor(rng() * chars.length)];
  return s;
}

function syntheticArtifact(layerCount: number, rationaleLen: number, seed: number): ChangeStackArtifactV1 {
  const rng = mulberry32(seed);
  const layers: Layer[] = [];
  for (let i = 0; i < layerCount; i++) {
    layers.push({
      id: `layer-${i}`,
      cohort_id: "cohort-1",
      order: i + 1,
      title: `Layer number ${i} with a descriptive title`,
      rationale: rationaleLen > 0 ? randString(rng, rationaleLen) : "Rationale.",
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
      pr_number: PR,
      base_sha: "0".repeat(40),
      head_sha: HEAD,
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

async function sampleArtifact(): Promise<ChangeStackArtifactV1> {
  return ChangeStackArtifactV1Schema.parse(JSON.parse(await readFixture("sample.artifact.json")));
}

function notesArtifact(opts: {
  hunks: number;
  noteLen: number;
  randomPaths: boolean;
  withNotes: boolean;
  seed: number;
}): ChangeStackArtifactV1 {
  const rng = mulberry32(opts.seed);
  const hunks: Layer["hunks"] = [];
  for (let i = 0; i < opts.hunks; i++) {
    const hunk: Layer["hunks"][number] = {
      hunk_id: `h_${i.toString(16).padStart(12, "0")}`,
      file: opts.randomPaths ? `src/${randString(rng, 40)}.ts` : `src/file-${i}.ts`,
    };
    if (opts.withNotes) {
      hunk.note = randString(rng, opts.noteLen);
      hunk.complexity = "high";
    }
    hunks.push(hunk);
  }
  return {
    schema_version: "1.0",
    snapshot: {
      repo: "acme/gateway",
      pr_number: PR,
      base_sha: "0".repeat(40),
      head_sha: HEAD,
      generated_at: "2026-01-01T00:00:00.000Z",
      generator_version: "1.0.0",
      model: "fake-model",
      stats: {
        files_changed: opts.hunks,
        additions: 1,
        deletions: 0,
        total_hunks: opts.hunks,
        moved_lines_collapsed: 0,
      },
    },
    overview: {
      headline: "Notes-heavy change set",
      narrative: "Narrative.",
      summary: "This pull request rewires many hunks and carries a per-hunk note on each one.",
      key_points: ["First point a reviewer must know.", "Second point a reviewer must know."],
      risk_level: "low",
      blast_radius: { affected_modules: [], upstream_callers: [], breaking_risks: [] },
    },
    cohorts: [{ id: "cohort-1", order: 1, title: "Everything", intent: "All of it." }],
    layers: [
      {
        id: "layer-0",
        cohort_id: "cohort-1",
        order: 1,
        title: "Carry a note on every hunk",
        rationale: "Rationale.",
        risk: "low",
        is_fallback: false,
        diagram: null,
        hunks,
      },
    ],
    findings: [],
    semantic_moves: [],
  };
}

function tableHeavyArtifact(opts: { layers: number; noteLen: number; seed: number }): ChangeStackArtifactV1 {
  const rng = mulberry32(opts.seed);
  const layers: Layer[] = [];
  for (let i = 0; i < opts.layers; i++) {
    layers.push({
      id: `layer-${i}`,
      cohort_id: "cohort-1",
      order: i + 1,
      title: `Layer ${i} ${"descriptive detail ".repeat(8)}`.slice(0, 118),
      rationale: "Rationale.",
      risk: "low",
      is_fallback: false,
      diagram: null,
      hunks: [
        {
          hunk_id: `h_${i.toString(16).padStart(12, "0")}`,
          file: `src/file-${i}.ts`,
          note: randString(rng, opts.noteLen),
          complexity: "high",
        },
      ],
    });
  }
  return {
    schema_version: "1.0",
    snapshot: {
      repo: "acme/gateway",
      pr_number: PR,
      base_sha: "0".repeat(40),
      head_sha: HEAD,
      generated_at: "2026-01-01T00:00:00.000Z",
      generator_version: "1.0.0",
      model: "fake-model",
      stats: {
        files_changed: opts.layers,
        additions: 1,
        deletions: 0,
        total_hunks: opts.layers,
        moved_lines_collapsed: 0,
      },
    },
    overview: {
      headline: "Table-heavy change set",
      narrative: "Narrative.",
      summary: "This pull request touches a great many layers, each with its own hunk and note.",
      key_points: ["Many layers, each with one hunk."],
      risk_level: "low",
      blast_radius: { affected_modules: [], upstream_callers: [], breaking_risks: [] },
    },
    cohorts: [{ id: "cohort-1", order: 1, title: "Everything", intent: "All of it." }],
    layers,
    findings: [],
    semantic_moves: [],
  };
}

function makeDeps(seed: Partial<FakeGitHubSeed> = {}): {
  deps: PublisherDeps;
  fake: ReturnType<typeof createFakeGitHub>;
  warnings: string[];
} {
  const fake = createFakeGitHub({ owner: "acme", repo: "gateway", pulls: {}, ...seed });
  const gh = createGitHubClient({
    token: "t",
    apiUrl: "https://api.github.com",
    owner: "acme",
    repo: "gateway",
    fetchImpl: fake.fetch,
  });
  const warnings: string[] = [];
  const logger: Logger = { info: () => undefined, debug: () => undefined, warn: (m) => warnings.push(m) };
  return { deps: { gh, logger, serverUrl: "https://github.com" }, fake, warnings };
}

function botComment(id: number, body: string, created_at = "2026-01-01T00:00:00.000Z"): IssueComment {
  return { id, body, user: { login: "github-actions[bot]", type: "Bot" }, created_at };
}

describe("classifySticky", () => {
  it("classifies by the second line", () => {
    expect(classifySticky(`${STICKY_MARKER}\n## Change Stack: x`)).toBe("walkthrough");
    expect(classifySticky(`${STICKY_MARKER}\n### Change Stack skipped\n...`)).toBe("skip-notice");
    expect(classifySticky(`${STICKY_MARKER}\n### Change Stack superseded\n...`)).toBe("superseded");
  });
});

describe("findStickyComment", () => {
  it("returns the earliest Bot comment carrying the marker", async () => {
    const { deps } = makeDeps({
      comments: {
        [PR]: [
          { id: 1, body: "unrelated", user: { login: "octo", type: "User" }, created_at: "2026-01-01T00:00:00Z" },
          botComment(2, `${STICKY_MARKER}\nlater`, "2026-01-02T00:00:00Z"),
          botComment(3, `${STICKY_MARKER}\nearliest`, "2026-01-01T12:00:00Z"),
          {
            id: 4,
            body: `${STICKY_MARKER}\nhuman`,
            user: { login: "x", type: "User" },
            created_at: "2025-01-01T00:00:00Z",
          },
        ],
      },
    });
    const sticky = await findStickyComment(deps.gh, PR);
    expect(sticky?.id).toBe(3);
  });

  it("returns null when there is no sticky", async () => {
    const { deps } = makeDeps({ comments: { [PR]: [] } });
    expect(await findStickyComment(deps.gh, PR)).toBeNull();
  });
});

describe("publishArtifact", () => {
  it("auto + small payload → inline, creating a comment with the payload", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const artifact = await sampleArtifact();
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" });
    expect(outcome.tier).toBe("inline");
    expect(outcome.created).toBe(true);
    expect(outcome.ref).toBeNull();
    expect(outcome.diagramIncluded).toBe(true);
    expect(outcome.trimmed).toBe(false);
    const body = fake.state.comments.get(PR)?.at(-1)?.body ?? "";
    expect(body).toContain("```changestack-v1");
    expect(fake.state.refs.size).toBe(0);
  });

  it("auto + oversize comment (payload still inline) → git-ref, trimmed to fit", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const artifact = syntheticArtifact(1600, 0, 1);
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" });
    expect(outcome.tier).toBe("git-ref");
    expect(outcome.trimmed).toBe(true);
    expect(outcome.ref).toBe(`refs/changestack/pr-${PR}/${HEAD}`);
    expect(fake.state.refs.has(`refs/changestack/pr-${PR}/${HEAD}`)).toBe(true);
    expect(outcome.warnings.some((w) => w.includes("trimmed"))).toBe(true);
  });

  function oversizedBlastArtifact(): ChangeStackArtifactV1 {
    const artifact = syntheticArtifact(3, 0, 4);
    artifact.overview.blast_radius.upstream_callers = Array.from(
      { length: 50 },
      (_, i) => `src/${"nested/".repeat(214)}caller-${i}.ts`,
    );
    return artifact;
  }

  it("git-ref-only keeps the comment under the limit when the blast radius is oversized", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishArtifact(deps, {
      prNumber: PR,
      artifact: oversizedBlastArtifact(),
      storageMode: "git-ref-only",
    });
    expect(outcome.tier).toBe("git-ref");
    expect(outcome.trimmed).toBe(true);
    expect(outcome.commentChars).toBeLessThanOrEqual(65536);
    expect((fake.state.comments.get(PR)?.at(-1)?.body ?? "").length).toBeLessThanOrEqual(65536);
    expect(outcome.warnings.some((w) => w.includes("trimmed"))).toBe(true);
  });

  it("comment-only markdown-only keeps the comment under the limit when the blast radius is oversized", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishArtifact(deps, {
      prNumber: PR,
      artifact: oversizedBlastArtifact(),
      storageMode: "comment-only",
    });
    expect(outcome.tier).toBe("markdown-only");
    expect(outcome.commentChars).toBeLessThanOrEqual(65536);
    expect((fake.state.comments.get(PR)?.at(-1)?.body ?? "").length).toBeLessThanOrEqual(65536);
  });

  it("git-ref-only writes blob→tree→commit→ref before the comment", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const artifact = await sampleArtifact();
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "git-ref-only" });
    expect(outcome.tier).toBe("git-ref");
    const paths = fake.state.requests.map((r) => `${r.method} ${r.path}`);
    const idx = (needle: string) => paths.findIndex((p) => p.includes(needle));
    expect(idx("POST /repos/acme/gateway/git/blobs")).toBeGreaterThanOrEqual(0);
    expect(idx("POST /repos/acme/gateway/git/blobs")).toBeLessThan(idx("POST /repos/acme/gateway/git/trees"));
    expect(idx("POST /repos/acme/gateway/git/trees")).toBeLessThan(idx("POST /repos/acme/gateway/git/commits"));
    expect(idx("POST /repos/acme/gateway/git/commits")).toBeLessThan(idx("POST /repos/acme/gateway/git/refs"));
    expect(idx("POST /repos/acme/gateway/git/refs")).toBeLessThan(idx("POST /repos/acme/gateway/issues/42/comments"));
  });

  it("comment-only + small payload → inline", async () => {
    const { deps } = makeDeps({ comments: { [PR]: [] } });
    const artifact = await sampleArtifact();
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "comment-only" });
    expect(outcome.tier).toBe("inline");
  });

  it("comment-only + oversize body (payload fits inline) → markdown-only reports zero published payload", async () => {
    const { deps, fake, warnings } = makeDeps({ comments: { [PR]: [] } });
    const artifact = syntheticArtifact(1600, 0, 2);
    const fullChars = (await encodeArtifact(artifact)).data.length;
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "comment-only" });
    expect(outcome.tier).toBe("markdown-only");
    expect(outcome.payloadChars).toBe(0);
    expect(outcome.gzipBytes).toBe(0);
    expect(fake.state.refs.size).toBe(0);
    const body = fake.state.comments.get(PR)?.at(-1)?.body ?? "";
    expect(body).not.toContain("```changestack-v1");
    expect(outcome.warnings.some((w) => w.includes("65536"))).toBe(true);
    expect(outcome.warnings.some((w) => w.includes(`Payload of ${fullChars} chars`))).toBe(true);
    expect(warnings).toEqual([]);
  });

  it("comment-only + payload over 48000 → markdown-only reports zero published payload", async () => {
    const { deps, warnings } = makeDeps({ comments: { [PR]: [] } });
    const artifact = syntheticArtifact(120, 500, 3);
    const fullChars = (await encodeArtifact(artifact)).data.length;
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "comment-only" });
    expect(outcome.tier).toBe("markdown-only");
    expect(outcome.payloadChars).toBe(0);
    expect(outcome.gzipBytes).toBe(0);
    expect(outcome.warnings.some((w) => w.includes(`Payload of ${fullChars} chars exceeds 48000`))).toBe(true);
    expect(warnings).toEqual([]);
  });

  it("updates an existing sticky instead of creating a new one", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [botComment(5, `${STICKY_MARKER}\n## Change Stack: old`)] } });
    const artifact = await sampleArtifact();
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" });
    expect(outcome.created).toBe(false);
    expect(outcome.commentId).toBe(5);
    expect(fake.state.comments.get(PR)).toHaveLength(1);
  });
});

describe("publishArtifact lean fallback (AA67 g)", () => {
  const encChars = async (a: ChangeStackArtifactV1): Promise<number> => (await encodeArtifact(a)).data.length;
  const overByNotes = (): ChangeStackArtifactV1 =>
    notesArtifact({ hunks: 300, noteLen: 240, randomPaths: false, withNotes: true, seed: 11 });
  const overEvenLean = (): ChangeStackArtifactV1 =>
    notesArtifact({ hunks: 1400, noteLen: 240, randomPaths: true, withNotes: true, seed: 22 });

  it("comment-only: an over-limit payload whose lean copy fits publishes lean inline", async () => {
    const artifact = overByNotes();
    expect(await encChars(artifact)).toBeGreaterThan(48000);
    expect(await encChars(leanArtifact(artifact))).toBeLessThanOrEqual(48000);

    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "comment-only" });
    expect(outcome.tier).toBe("inline");
    expect(outcome.warnings).toContain(
      "The payload was over the inline limit, so hunk notes were left out of the embedded walkthrough.",
    );
    expect(fake.state.refs.size).toBe(0);
    expect(outcome.payloadChars).toBe(await encChars(leanArtifact(artifact)));

    const body = fake.state.comments.get(PR)?.at(-1)?.body ?? "";
    const envelope = extractEnvelopeFromMarkdown(body);
    if (envelope?.mode !== "inline") throw new Error("expected an inline envelope");
    const decoded = await decodeArtifact(envelope.data);
    for (const layer of decoded.layers) {
      for (const h of layer.hunks) {
        expect(h.note).toBeUndefined();
        expect(h.complexity).toBeUndefined();
      }
    }
    expect(decoded.overview.summary).toBe(artifact.overview.summary);
    expect(decoded.overview.key_points).toEqual(artifact.overview.key_points);
  });

  it("comment-only: when even the lean copy is over the inline limit, publishes markdown-only", async () => {
    const artifact = overEvenLean();
    expect(await encChars(leanArtifact(artifact))).toBeGreaterThan(48000);

    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "comment-only" });
    expect(outcome.tier).toBe("markdown-only");
    expect(outcome.payloadChars).toBe(0);
    expect(outcome.gzipBytes).toBe(0);
    const body = fake.state.comments.get(PR)?.at(-1)?.body ?? "";
    expect(body).not.toContain("```changestack-v1");
    expect(outcome.warnings.some((w) => w.includes("exceeds 48000"))).toBe(true);
  });

  it("a lean copy that fits inline but whose lean body overflows the comment stays markdown-only / rethrows", async () => {
    const artifact = tableHeavyArtifact({ layers: 550, noteLen: 240, seed: 31 });
    const fullChars = (await encodeArtifact(artifact)).data.length;
    const lean = leanArtifact(artifact);
    const leanEnc = await encodeArtifact(lean);
    expect(fullChars).toBeGreaterThan(48000);
    expect(leanEnc.data.length).toBeLessThanOrEqual(48000);

    const leanEnvelope = buildInlineEnvelope(lean.snapshot.head_sha, leanEnc.data);
    const leanFull = renderStickyComment({
      artifact: lean,
      envelope: leanEnvelope,
      gzipBytes: leanEnc.gzipBytes,
      serverUrl: "https://github.com",
      form: "full",
    });
    const leanNoDiagram = renderStickyComment({
      artifact: lean,
      envelope: leanEnvelope,
      gzipBytes: leanEnc.gzipBytes,
      serverUrl: "https://github.com",
      form: "no-diagram",
    });
    expect(leanFull.length).toBeGreaterThan(65536);
    expect(leanNoDiagram.length).toBeGreaterThan(65536);

    const commentOnly = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishArtifact(commentOnly.deps, { prNumber: PR, artifact, storageMode: "comment-only" });
    expect(outcome.tier).toBe("markdown-only");
    expect(outcome.payloadChars).toBe(0);
    expect(outcome.gzipBytes).toBe(0);
    expect(outcome.warnings.some((w) => w.includes("exceeds 48000"))).toBe(true);

    for (const status of [403, 404]) {
      const auto = makeDeps({
        comments: { [PR]: [] },
        failures: [{ method: "POST", path: /\/git\/blobs/, status }],
      });
      await expect(publishArtifact(auto.deps, { prNumber: PR, artifact, storageMode: "auto" })).rejects.toMatchObject({
        status,
      });
      expect(auto.fake.state.comments.get(PR) ?? []).toHaveLength(0);
    }
  });

  it("auto: the same over-limit artifact with a working ref write carries the notes in the ref", async () => {
    const artifact = overByNotes();
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" });
    expect(outcome.tier).toBe("git-ref");
    expect(fake.state.refs.size).toBe(1);
    const blob = [...fake.state.blobs.values()][0] ?? "";
    const stored = await decodeArtifact(blob);
    expect(stored.layers[0]?.hunks[0]?.note).toBeDefined();
    expect(stored.layers[0]?.hunks[0]?.complexity).toBe("high");
  });

  it.each([403, 404])("auto: a %i on the ref write falls back to lean inline with that status", async (status) => {
    const artifact = overByNotes();
    const { deps, fake } = makeDeps({
      comments: { [PR]: [] },
      failures: [{ method: "POST", path: /\/git\/blobs/, status }],
    });
    const outcome = await publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" });
    expect(outcome.tier).toBe("inline");
    expect(outcome.warnings).toContain(
      `The payload ref could not be written (HTTP ${status}), so the walkthrough was embedded without hunk notes.`,
    );
    expect(fake.state.refs.size).toBe(0);
    const body = fake.state.comments.get(PR)?.at(-1)?.body ?? "";
    const envelope = extractEnvelopeFromMarkdown(body);
    if (envelope?.mode !== "inline") throw new Error("expected an inline envelope");
    const decoded = await decodeArtifact(envelope.data);
    for (const layer of decoded.layers) {
      for (const h of layer.hunks) {
        expect(h.note).toBeUndefined();
        expect(h.complexity).toBeUndefined();
      }
    }
  });

  it("auto: a 500 on the ref write propagates", async () => {
    const artifact = overByNotes();
    const { deps } = makeDeps({
      comments: { [PR]: [] },
      failures: [{ method: "POST", path: /\/git\/refs/, status: 500 }],
    });
    await expect(publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" })).rejects.toMatchObject({
      status: 500,
    });
  });

  it("auto: a 404 on the ref write propagates when the lean copy does not fit", async () => {
    const artifact = overEvenLean();
    expect(await encChars(leanArtifact(artifact))).toBeGreaterThan(48000);
    const { deps } = makeDeps({
      comments: { [PR]: [] },
      failures: [{ method: "POST", path: /\/git\/refs/, status: 404 }],
    });
    await expect(publishArtifact(deps, { prNumber: PR, artifact, storageMode: "auto" })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("leanArtifact", () => {
  it("does not mutate its input", () => {
    const artifact = notesArtifact({ hunks: 3, noteLen: 40, randomPaths: false, withNotes: true, seed: 5 });
    const before = JSON.stringify(artifact);
    const lean = leanArtifact(artifact);
    expect(JSON.stringify(artifact)).toBe(before);
    for (const layer of artifact.layers) {
      for (const h of layer.hunks) {
        expect(h.note).toBeDefined();
        expect(h.complexity).toBe("high");
      }
    }
    for (const layer of lean.layers) {
      for (const h of layer.hunks) {
        expect(h.note).toBeUndefined();
        expect(h.complexity).toBeUndefined();
      }
    }
  });
});

describe("writeOrphanRef", () => {
  it("creates the ref, and a 422 on a second attempt forces an update", async () => {
    const { deps, fake } = makeDeps();
    const args = { prNumber: PR, headSha: HEAD, data: "ZGF0YQ==", gzipBytes: 4 };
    const first = await writeOrphanRef(deps.gh, args);
    expect(first.mode).toBe("git-ref");
    expect(first.ref).toBe(`refs/changestack/pr-${PR}/${HEAD}`);
    expect(first.size_bytes).toBe(4);
    await writeOrphanRef(deps.gh, args);
    const patched = fake.state.requests.some((r) => r.method === "PATCH" && r.path.includes("/git/refs/"));
    expect(patched).toBe(true);
  });

  it("writes an orphan commit with no parents and a single changestack.v1.json.gz tree entry", async () => {
    const { deps, fake } = makeDeps();
    await writeOrphanRef(deps.gh, { prNumber: PR, headSha: HEAD, data: "ZGF0YQ==", gzipBytes: 4 });

    const commits = [...fake.state.commits.values()];
    expect(commits).toHaveLength(1);
    const commit = commits[0];
    expect(commit?.parents).toEqual([]);

    const tree = fake.state.trees.get(commit?.tree ?? "") as Array<{
      path: string;
      mode: string;
      type: string;
      sha: string;
    }>;
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ path: "changestack.v1.json.gz", mode: "100644", type: "blob" });
    expect(typeof tree[0]?.sha).toBe("string");

    expect(fake.state.blobs.get(tree[0]?.sha ?? "")).toBe("ZGF0YQ==");
  });
});

describe("cleanupRefs", () => {
  it("deletes every ref under the PR prefix and returns their names", async () => {
    const refs: Record<string, string> = {
      [`refs/changestack/pr-${PR}/${"a".repeat(40)}`]: "c1",
      [`refs/changestack/pr-${PR}/${"b".repeat(40)}`]: "c2",
      "refs/changestack/pr-99/other": "c3",
    };
    const { deps, fake } = makeDeps({ refs });
    const deleted = await cleanupRefs(deps, PR);
    expect(deleted).toHaveLength(2);
    expect(deleted.every((r) => r.startsWith(`refs/changestack/pr-${PR}/`))).toBe(true);
    expect([...fake.state.refs.keys()]).toEqual(["refs/changestack/pr-99/other"]);
  });

  it("succeeds when a listed ref was already deleted by a concurrent cleanup", async () => {
    const refs: Record<string, string> = {
      [`refs/changestack/pr-${PR}/${"a".repeat(40)}`]: "c1",
      [`refs/changestack/pr-${PR}/${"b".repeat(40)}`]: "c2",
    };
    const { deps, fake } = makeDeps({
      refs,
      failures: [{ method: "DELETE", path: /\/git\/refs\//, status: 404 }],
    });
    const deleted = await cleanupRefs(deps, PR);
    expect(deleted).toHaveLength(2);
    expect(fake.state.requests.filter((r) => r.method === "DELETE")).toHaveLength(2);
  });
});

describe("publishSkip", () => {
  const skipArgs = {
    prNumber: PR,
    headSha: HEAD,
    reason: "Below configured lower bound (0/2 files)",
    commentOnSkip: false,
    forceLabel: "changestack:force",
    forceable: true,
  };

  it("none + comment-on-skip false → no write", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishSkip(deps, skipArgs);
    expect(outcome).toEqual({ action: "none", commentId: null });
    expect(fake.state.requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("none + comment-on-skip true → creates a skip notice", async () => {
    const { deps, fake } = makeDeps({ comments: { [PR]: [] } });
    const outcome = await publishSkip(deps, { ...skipArgs, commentOnSkip: true });
    expect(outcome.action).toBe("created-notice");
    expect(classifySticky(fake.state.comments.get(PR)?.at(-1)?.body ?? "")).toBe("skip-notice");
  });

  it("existing walkthrough → superseded notice replaces the payload", async () => {
    const { deps, fake } = makeDeps({
      comments: { [PR]: [botComment(5, `${STICKY_MARKER}\n## Change Stack: old\n\n<details>`)] },
    });
    const outcome = await publishSkip(deps, skipArgs);
    expect(outcome.action).toBe("superseded");
    const updated = fake.state.comments.get(PR)?.find((c) => c.id === 5)?.body ?? "";
    expect(classifySticky(updated)).toBe("superseded");
    expect(updated).not.toContain("<details>");
  });

  it("existing superseded notice with the same body → unchanged, no PATCH", async () => {
    const existing = renderSupersededNotice({
      headSha: HEAD,
      reason: skipArgs.reason,
      forceLabel: skipArgs.forceLabel,
      forceable: true,
    });
    const { deps, fake } = makeDeps({ comments: { [PR]: [botComment(8, existing)] } });
    const outcome = await publishSkip(deps, skipArgs);
    expect(outcome).toEqual({ action: "unchanged", commentId: 8 });
    expect(fake.state.requests.some((r) => r.method === "PATCH")).toBe(false);
  });

  it("existing superseded notice re-rendered for a new head sha → superseded", async () => {
    const old = renderSupersededNotice({
      headSha: "b".repeat(40),
      reason: skipArgs.reason,
      forceLabel: skipArgs.forceLabel,
      forceable: true,
    });
    const { deps, fake } = makeDeps({ comments: { [PR]: [botComment(9, old)] } });
    const outcome = await publishSkip(deps, skipArgs);
    expect(outcome.action).toBe("superseded");
    const updated = fake.state.comments.get(PR)?.find((c) => c.id === 9)?.body ?? "";
    expect(classifySticky(updated)).toBe("superseded");
    expect(updated).toContain(HEAD.slice(0, 7));
    expect(updated).not.toContain("b".repeat(7));
  });

  it("existing skip-notice with same body → unchanged", async () => {
    const existing = renderSkipNotice({
      headSha: HEAD,
      reason: skipArgs.reason,
      forceLabel: skipArgs.forceLabel,
      forceable: true,
    });
    const { deps } = makeDeps({ comments: { [PR]: [botComment(6, existing)] } });
    const outcome = await publishSkip(deps, skipArgs);
    expect(outcome).toEqual({ action: "unchanged", commentId: 6 });
  });

  it("existing skip-notice re-rendered for a new head sha → updated-notice", async () => {
    const old = renderSkipNotice({
      headSha: "b".repeat(40),
      reason: skipArgs.reason,
      forceLabel: skipArgs.forceLabel,
      forceable: true,
    });
    const { deps, fake } = makeDeps({ comments: { [PR]: [botComment(7, old)] } });
    const outcome = await publishSkip(deps, skipArgs);
    expect(outcome.action).toBe("updated-notice");
    const updated = fake.state.comments.get(PR)?.find((c) => c.id === 7)?.body ?? "";
    expect(updated).toContain(HEAD.slice(0, 7));
  });
});
