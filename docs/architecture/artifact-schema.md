# Artifact format

The artifact is the document the Action produces and the extension consumes. It is JSON, versioned, and validated against a schema on both sides. This page is the field reference for version 1.0.

The artifact stores structure, coordinates, ids and prose. It never stores file bodies: the code is reconstructed by mapping the artifact's hunk coordinates onto the live diff. This is what keeps the artifact small enough to travel in a comment and what prevents it from duplicating your source.

A machine-readable JSON Schema is generated from the same definitions by the schema package's build and published with this site, at [`changestack-artifact-v1.schema.json`](https://open-change-stack.dortort.dev/changestack-artifact-v1.schema.json). The tables below describe the same shape in prose.

The 1.1.0 Action adds four optional keys and nothing else: `overview.summary`, `overview.key_points`, `layers[].depends_on` and `layers[].hunks[].complexity`. Each is optional, so `schema_version` stays `"1.0"` and an older reader simply ignores the keys it does not know, while a 1.1.0 reader falls back to the narrative and shows a hunk as "Unrated" when the keys are absent. The published JSON Schema sets `additionalProperties: false`, so an external validator that pins the generated file rejects a 1.1.0 artifact until it refreshes the schema; the extension and the Action do not use that file to validate and are unaffected.

## Top level

```json
{
  "schema_version": "1.0",
  "snapshot": { },
  "overview": { },
  "cohorts": [ ],
  "layers": [ ],
  "findings": [ ],
  "semantic_moves": [ ]
}
```

| Field | Type | Notes |
|---|---|---|
| `schema_version` | `"1.0"` | Literal. Readers reject anything else. |
| `snapshot` | object | What was analyzed and the diff statistics. |
| `overview` | object | The headline, narrative, overall risk and blast radius. |
| `cohorts` | array, at least 1 | Top-level groupings of layers. |
| `layers` | array, at least 1 | Ordered layers of hunks. |
| `findings` | array | Zero or more findings. |
| `semantic_moves` | array | Zero or more detected moves. |

## `snapshot`

| Field | Type | Notes |
|---|---|---|
| `repo` | string | `owner/name`. |
| `pr_number` | positive integer | The pull request number. |
| `base_sha` | string (≥ 7 chars) | The pull request base commit. |
| `head_sha` | string (≥ 7 chars) | The analyzed head commit. Producers write full 40-character SHAs. |
| `generated_at` | ISO 8601 UTC | A `Z` timestamp. |
| `generator_version` | string | The Action version that produced it. |
| `model` | string | The model id, or `none` for the generated-only path. |
| `stats` | object | `files_changed`, `additions`, `deletions`, `total_hunks`, `moved_lines_collapsed`, all non-negative integers. |

The head SHA in the snapshot must equal the SHA in the transport envelope; a mismatch makes the payload invalid and the extension injects nothing.

## `overview`

| Field | Type | Notes |
|---|---|---|
| `headline` | string, ≤ 140 | One-line summary. |
| `narrative` | string, ≤ 2000 | The prose walkthrough. Always present; the Action composes it from the summary and key points when it has them. |
| `summary` | string, ≤ 1000, optional | A plain-language summary of the change. Absent on an older artifact; a 1.1.0 reader then falls back to the narrative. |
| `key_points` | string array (≤ 10 of ≤ 300), optional | Short points a reviewer must know. Absent on an older artifact. |
| `risk_level` | `low` / `medium` / `high` | Overall risk. |
| `blast_radius.affected_modules` | string array | Modules the change touches. |
| `blast_radius.upstream_callers` | string array | Callers outside the diff (checkout mode only). |
| `blast_radius.breaking_risks` | string array | Specific breaking risks. |

## `cohorts[]`

| Field | Type | Notes |
|---|---|---|
| `id` | string | Unique cohort id. |
| `order` | positive integer | Sort position; renumbered from 1. |
| `title` | string, ≤ 100 | Cohort title. |
| `intent` | string, ≤ 400 | What the cohort is for. |

A synthetic `cohort-other` ("Other changes") is added only when a deterministic layer (the fallback or generated layer) exists.

## `layers[]`

| Field | Type | Notes |
|---|---|---|
| `id` | string | Unique layer id. Some ids are reserved (see below). |
| `cohort_id` | string | The cohort this layer belongs to. |
| `order` | positive integer | Sort position within the artifact; renumbered from 1. |
| `title` | string, ≤ 120 | Layer title. |
| `rationale` | string, ≤ 600 | Why these hunks belong together. |
| `risk` | `low` / `medium` / `high` | Layer risk. |
| `is_fallback` | boolean | True for the "Remaining Changes" fallback layer. |
| `depends_on` | string array (≤ 20 layer ids), optional | Earlier layers whose changes this layer builds on. Only lower-order layers are kept; set on LLM layers only. |
| `diagram` | object or `null` | A Mermaid diagram, or null. |
| `hunks` | array, at least 1 | References to the hunks in this layer. |

### `layers[].hunks[]`

| Field | Type | Notes |
|---|---|---|
| `hunk_id` | string matching `h_` + 12 hex | The stable hunk id. |
| `file` | string | The post-image path. |
| `note` | string, ≤ 280, optional | A per-hunk note, summarising what the hunk changes. |
| `complexity` | `low` / `medium` / `high`, optional | The hunk's review complexity. The enum is closed: a 1.1.0 reader rejects any other value, so a new rating would need a new key. |
| `focus_lines` | integer array, ≤ 10, optional | Lines to draw attention to; values outside the hunk are dropped. |

### `layers[].diagram`

| Field | Type | Notes |
|---|---|---|
| `type` | `sequence` / `state` / `er` / `flowchart` | The declared diagram type. |
| `title` | string, ≤ 120 | Diagram title. |
| `mermaid` | string, 10 to 8000 chars | Mermaid source. Never truncated; dropped whole if unsafe or unparseable. |
| `node_links` | map of node id → hunk ids | Clicking a linked node scrolls to its hunk. |

### Reserved ids

Three layer ids have fixed meanings and cannot be produced by the model:

- `layer-uncategorized`: the server-side fallback, "Remaining Changes", holding any hunk no other layer claimed.
- `layer-generated`: "Lockfiles & Generated Assets", which never goes to the model and is labelled "not analyzed".
- `client-remaining`: the extension-only "Remaining changes" group for live hunks the artifact does not know. Its title differs from the server fallback on purpose, so the two are distinguishable.

## `findings[]`

| Field | Type | Notes |
|---|---|---|
| `id` | string | Unique finding id. |
| `severity` | `critical` / `major` / `minor` | Severity. |
| `category` | `correctness` / `security` / `concurrency` / `performance` / `architecture` / `merge_conflict` | Category. |
| `title` | string, ≤ 140 | Short title. |
| `explanation` | string, ≤ 1200 | The detail. |
| `location` | line range | File, start and end line, and side. |
| `layer_id` | string | The layer this finding belongs to. |
| `suggestion_code` | string, optional | A suggested replacement, offered only for RIGHT-side findings. |

A finding's `location.file` is always the post-image path, even for a LEFT-side anchor, because GitHub review threads address renamed files by their current path. Findings are anchored to a real hunk on the stated side, or dropped.

## `semantic_moves[]`

| Field | Type | Notes |
|---|---|---|
| `id` | string | `m1`, `m2`, … in detection order. |
| `from` | line range (side LEFT) | Where the code came from. |
| `to` | line range (side RIGHT) | Where it went. |
| `similarity` | number, 0.85 to 1 | Rounded to four decimals, never below 0.85. |
| `token_edits` | non-negative integer | How many token edits separate the two. |
| `summary` | string, ≤ 240 | A one-line description. |
| `covered_hunk_ids` | string array, at least 1 | The hunks the move spans. |

## Line ranges

A line range is `{ file, start_line, end_line, side }`, where `side` is `LEFT` (old side) or `RIGHT` (new side, the default). Start and end lines are positive integers.

## Transport

The artifact is serialized, gzipped and base64-encoded, then wrapped in a transport envelope: an inline envelope carries the data itself, and a git-ref envelope carries a pointer to the blob. The envelope records the head SHA, which must match the artifact's snapshot. See [Payload storage](/guide/storage).
