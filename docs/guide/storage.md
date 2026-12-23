# Payload storage

The Action has no server, so the analysis has to live somewhere the extension can read it back: in the pull request comment or in your repository's git database. This page explains the two tiers, how `storage-mode` chooses between them, and what happens to the stored data over time.

## The two tiers

The analysis is serialized to JSON, compressed with gzip and base64-encoded. That encoded payload goes in one of two places:

- **Inline (Tier 1):** the payload is embedded in the sticky comment itself, inside a collapsed `<details>` block. The extension reads it straight from the page. This needs no token for a public repository.
- **Git ref (Tier 2):** the payload is written as a blob under a ref named `refs/changestack/pr-<number>/<head-sha>` in your repository, and the comment carries only a small pointer to it. The extension fetches the blob through the API, anonymously on a public repository (subject to GitHub's anonymous rate limit) or with your token on a private one.

A comment can hold roughly 65,000 characters, so a large analysis does not fit inline. The inline tier is used only when the encoded payload is at most 48,000 characters and the whole rendered comment still fits; otherwise the Action falls back to the git-ref tier.

## How the tier is chosen

```mermaid
flowchart TD
  Start[Encoded payload] --> Mode{storage-mode}
  Mode -->|git-ref-only| Ref[Write git ref<br/>comment carries a pointer]
  Mode -->|comment-only| CFits{Fits inline<br/>and comment fits?}
  Mode -->|auto| AFits{Fits inline<br/>and comment fits?}
  CFits -->|yes| Inline[Embed payload in comment]
  CFits -->|no| Markdown[Walkthrough only<br/>no payload, warn]
  AFits -->|yes| Inline
  AFits -->|no| Ref
```

- **`auto`** (the default) uses the inline tier when the payload fits and falls back to the git ref otherwise. This is the right choice for almost every repository.
- **`git-ref-only`** always writes the ref. Use it when you prefer to keep comments small, or when your repository policy forbids large comment bodies.
- **`comment-only`** never writes a ref. When the payload does not fit inline, the Action posts the walkthrough **without** a payload block and warns in the step summary. The comment is still a readable review; the extension simply has no artifact to hydrate from, so it shows nothing for that pull request. Use this mode only when you cannot grant `contents: write`.

Within a tier the Action renders the comment in up to three forms until it fits the 65,536-character limit: the **full** walkthrough with its diagram, the same walkthrough **without the diagram**, and a **trimmed** form that shortens the narrative to 500 characters and collapses the tail of the layer table and the blast-radius lists into "… N more" rows. The inline tier only ever uses the full or no-diagram form; it never trims. So in `auto` mode, if the encoded payload is over 48,000 characters or neither inline form fits, the Action falls back to the git-ref tier first, and only there (where the comment carries just a small pointer) does it drop the diagram and then trim to fit. The trimmed form therefore appears only in the `git-ref-only` and `comment-only` modes and in the git-ref fallback of `auto`, never alongside an inline payload.

## Write order

For the git-ref tier the Action writes the ref **before** the comment: it creates the blob, a tree, a parentless commit and the ref, and only then posts the comment that points at it. The comment never references a ref that does not exist yet. If the ref already exists for that head, the write becomes a forced update.

## Retention

Tier 2 refs are the only per-commit history Open Change Stack keeps. Each analyzed head gets its own ref, so the refs accumulate as a pull request gains commits.

By default the same-repository workflow listens for the `closed` event, and on close the Action deletes every ref under `refs/changestack/pr-<number>/`. After that:

- the pointer in the sticky comment no longer resolves, and
- the extension shows nothing for that closed pull request.

This is a deliberate fail-closed behavior: once the data is gone, nothing pretends it is still there.

If you want to keep the snapshots forever, to browse the analysis of a merged pull request later for instance, **remove `closed` from the workflow's trigger types**. The refs are then never deleted and remain in your repository's git database. The cost is storage: one small gzipped blob per analyzed commit, kept indefinitely. This is the only knob; there is no separate retention input. Fork pull requests are cleaned up by a separate workflow, because the same-repository workflow skips fork closes; see [Fork pull request setup](/guide/fork-prs#cleaning-up-refs-for-fork-pull-requests).

## What is stored

The payload is the artifact and nothing else: layer structure, hunk coordinates and ids, the model's prose, findings and the diagram text. It never contains file bodies. The extension reconstructs the code by reading the live diff from GitHub and mapping the artifact's coordinates onto it. The exact shape is the [artifact format](/architecture/artifact-schema).
