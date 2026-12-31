# Analysis pipeline

The Action turns a pull request into an artifact in a fixed sequence of stages. Everything except the single model call is deterministic, so the same diff and the same model output produce the same artifact apart from the `generated_at` timestamp, which records the moment the Action ran.

```mermaid
flowchart TD
  Live[Read live PR: head, base, labels, title, body] --> Max{changedFiles > max-files?}
  Max -->|yes| Skip[Publish skip or superseded notice]
  Max -->|no| Diff[Get diff: git or REST]
  Diff --> Parse[Parse unified diff into hunks]
  Parse --> Checks[api-only: re-read head, skip if it moved · checkout: local vs REST parity probe]
  Checks --> Hunks{Any hunks at all?}
  Hunks -->|none| Skip
  Hunks -->|yes| Gate{Stage 0 gate}
  Gate -->|skip| Skip
  Gate -->|run| Analyze[Analyze]
  Analyze -->|only generated hunks| Gen[Generated-only artifact, no model]
  Analyze -->|analyzable hunks| B[Stage B: structure]
  B --> C[Stage C: synthesis]
  C --> M[Merge deterministic + model parts]
  Gen --> M
  M --> D[Stage D: verify and repair]
  D --> Pub[Publish artifact]
```

## Read the live pull request

The live pull request is authoritative for the head and base commits, the labels, and the title and body. The workflow event can be stale on a re-run, so the Action re-reads the pull request rather than trusting the event payload.

A `closed` event short-circuits everything: the Action deletes the pull request's refs and exits. A pull request above `max-files` is skipped here, before any diff is fetched.

## Get and parse the diff

With a checkout, the Action runs a pinned `git diff`: the options are fixed so that runner or repository configuration cannot change the paths or hunks. In API-only mode it fetches the REST diff instead. The diff is parsed into a manifest of hunks, each with a stable id computed from its path and coordinates. A pull request whose parsed file count is above `max-files` is skipped here too.

In API-only mode the Action then re-reads the pull request: if the head moved while the diff was being fetched, it stops without writing, because the diff may already describe a newer head. In checkout mode it instead fetches GitHub's REST diff and compares the two hunk-id sets. Any disagreement is reported in a warning and the step summary; it never changes the artifact. This parity probe is how local-versus-GitHub differences are surfaced rather than hidden.

## Stage 0: the gate

Only once the diff is parsed does the gate decide whether to analyze the change, from the diff, the labels and your thresholds. This is covered in full in [the Stage 0 gate](/guide/stage-0). A skip publishes a notice (or nothing) and stops; the model is never called and no grammar is loaded.

If the diff has no analyzable hunks (only lockfiles and generated files) but passes the gate, the Action takes the generated-only path: it builds a single generated layer, calls no model, and publishes. See [lockfile-only pull requests](/guide/stage-0#lockfile-only-pull-requests).

## Stage B: structure

Stage B builds everything that does not need a model, from the file contents:

- **Symbols.** Tree-sitter grammars (for the supported languages) find the top-level symbols each hunk touches.
- **Reading order.** Files are ordered foundation-first so the model sees schema and core code before UI and tests. The order comes from a path-category ranking, refined by the relative imports between changed files for the languages whose imports name files: TypeScript, JavaScript, Python and Ruby. Go, Rust, Java and C# name packages or modules rather than files, so they contribute no import edges and are ordered by path category alone.
- **Moves.** Contiguous runs of deleted and added lines are compared; a close match becomes a semantic move, so relocated code is summarized instead of re-read.
- **Upstream callers.** For exported symbols that changed, a repository search finds callers outside the diff (checkout mode only).

Stage B is fail-soft: a file it cannot parse is skipped with no symbols or moves, and a runtime failure never aborts the run. Files whose language has no bundled grammar skip symbol and move analysis.

## Stage C: synthesis

Stage C is the one model call. It builds a prompt from the reading order, a hunk registry, the moves and the diff bodies, all wrapped so that nothing in the untrusted diff can be read as an instruction. The model returns only the narrative parts: a plain-language summary and key points, the overview, cohorts, ordered layers with their dependencies, per-layer diagrams, per-hunk notes and complexity ratings, and findings. It never returns the statistics, snapshot, moves or upstream callers; those are computed deterministically. The prompt asks for at most seven layers, grouped by concern rather than by file.

A pull request that fits the budget goes in a single pass; a larger one is split into directory batches that are each summarized (a short note and a complexity rating per hunk) and then reduced into one result. 1.0 already used map-reduce once the diff passed the 60,000-token input budget; 1.1.0 changes the split in two ways. First, a single pass now also needs its output estimate, 4,000 tokens plus 80 per hunk, to stay within 12,000 tokens, so a diff of more than 100 hunks uses map-reduce even when it fits the input budget. Second, map batches still close at 15,000 input tokens, as in 1.0, and now also close at 120 hunks, so a diff with many short hunks takes more map calls than 1.0 did: the 8,000-hunk tier-2 diff needs about 67. A single hunk whose own estimate is over 15,000 tokens is never split; it is kept intact in a batch of its own. An unusable response (cut off, refused, or not valid against the shape-only schema) is retried once for a single pass or the reduce call; a second failure fails the step. Map calls are never retried.

## Merge and Stage D: verify

Merge combines the model's narrative with the deterministic layers, the snapshot and the computed statistics. Stage D then verifies and repairs the merged whole so the final artifact is always valid:

- out-of-range line numbers, over-long strings and invented ids are repaired, not rejected; truncation is word-aware, cutting at a sentence or word boundary rather than mid-word;
- every hunk is placed in at least one layer, so anything the model left out lands in a fallback "Remaining Changes" layer;
- a note and complexity the model omitted are backfilled from the map summaries, and the generated layer never gets either;
- when more than ten layers survive, adjacent layers in the same cohort are merged, lowest risk first, down to seven, and `depends_on` is resolved to the earlier layers that remain;
- findings are calibrated: one that refutes itself ("the code is correct") or wrongly claims a version, tag or package does not exist is dropped, while ordinary defects are kept;
- findings are anchored to a real hunk on the stated side, or dropped;
- each diagram is parsed and sanitized, and a diagram that fails or contains unsafe markup is dropped;
- a humanize pass rewrites any raw hunk, layer or finding id in prose into a file-and-line label or a layer number, strips stray Markdown, and composes the narrative from the summary and key points.

Stage D never asks the model to try again. It is total: every shape-valid model output becomes a valid artifact. Because it is deterministic, the artifact is reproducible from the same inputs, except for the `generated_at` timestamp, which is the current time. The exact repairs are enforced by the [invariants](/architecture/invariants).

## Publish

Finally the Action serializes the artifact and publishes it as a sticky comment, with a git ref when the payload is too large for a comment. See [Payload storage](/guide/storage). A run that fails at any step leaves an existing walkthrough comment untouched.
