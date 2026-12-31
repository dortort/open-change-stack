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

- **`auto`** (the default) uses the inline tier when the payload fits and falls back to the git ref otherwise. This is the right choice for almost every repository. If the ref write itself fails with a permissions error (HTTP 403 or 404), the Action tries once more to embed the analysis inline as a **lean** copy, the same walkthrough with the per-hunk notes and complexity ratings left out (so the extension shows those hunks as Unrated), and only rethrows the error when even the lean copy will not fit. The warning `The payload ref could not be written (HTTP {status}), so the walkthrough was embedded without hunk notes.` goes to the Action log and the job summary, not into the sticky comment.
- **`git-ref-only`** always writes the ref. Use it when you prefer to keep comments small, or when your repository policy forbids large comment bodies.
- **`comment-only`** never writes a ref. When the full payload is over the inline limit, the Action first tries to embed a **lean** copy, the walkthrough without the per-hunk notes and complexity ratings (so the extension shows those hunks as Unrated), and, when that fits, logs the warning `The payload was over the inline limit, so hunk notes were left out of the embedded walkthrough.` to the Action log and the job summary. Only when even the lean copy will not fit does it post the walkthrough **without** a payload block and warn the same way; the comment is still a readable review, but the extension then has no artifact to hydrate from, so it shows nothing for that pull request. Use this mode only when you cannot grant `contents: write`.

Within a tier the Action renders the comment in up to three forms until it fits the 65,536-character limit: the **full** walkthrough with its diagram, the same walkthrough **without the diagram**, and a **trimmed** form that shortens the summary (or the narrative when there is no summary) to 500 characters, drops the key points, and collapses the tail of the layer table and the blast-radius lists into "… N more" rows. The inline tier only ever uses the full or no-diagram form; it never trims. So in `auto` mode, if the encoded payload is over 48,000 characters or neither inline form fits, the Action falls back to the git-ref tier first, and only there (where the comment carries just a small pointer) does it drop the diagram and then trim to fit. The trimmed form therefore appears only in the `git-ref-only` and `comment-only` modes and in the git-ref fallback of `auto`, never alongside an inline payload.

## Write order

For the git-ref tier the Action writes the ref **before** the comment: it creates the blob, a tree, a parentless commit and the ref, and only then posts the comment that points at it. The comment never references a ref that does not exist yet. If the ref already exists for that head, the write becomes a forced update.

## Retention

Tier 2 refs are the only per-commit history Open Change Stack keeps. Each analyzed head gets its own ref, so the refs accumulate as a pull request gains commits.

By default the same-repository workflow listens for the `closed` event, and on close the Action deletes every ref under `refs/changestack/pr-<number>/`. It deletes only those refs. It does not edit or remove the sticky comment, and an inline payload was never a ref, so cleanup leaves it in place. What the extension shows for the closed pull request afterwards depends on the tier:

- **Inline payload.** The analysis sits in the comment, not in a ref, so cleanup removes nothing it depends on. The extension decodes the payload from the comment as before and opens the full workspace for the closed pull request.
- **Git ref.** The comment keeps a pointer that addresses the blob by its SHA, and the extension fetches the blob by that SHA rather than by the deleted ref name. Deleting the ref leaves the blob unreferenced, but Git does not drop an unreferenced blob right away; GitHub keeps serving it until it garbage-collects, and while it does the workspace still loads in full. Once the blob is gone the fetch fails, and the extension injects the tab and shows an error panel with a Retry control, plus a sign-in prompt when you are signed out. It never shows a blank page.

Cleanup therefore reclaims the git storage a pull request used; it is not a privacy switch. It does not retract an analysis the extension can still read. To take the analysis out of view, edit or delete the sticky comment too.

If you want to keep the snapshots forever, to browse the analysis of a merged pull request later for instance, **remove `closed` from the workflow's trigger types**. The refs are then never deleted and remain in your repository's git database. The cost is storage: one small gzipped blob per analyzed commit, kept indefinitely. This is the only knob; there is no separate retention input. Fork pull requests are cleaned up by a separate workflow, because the same-repository workflow skips fork closes; see [Fork pull request setup](/guide/fork-prs#cleaning-up-refs-for-fork-pull-requests).

## What is stored

The payload is the artifact and nothing else: layer structure, hunk coordinates and ids, the model's prose, findings and the diagram text. It never contains file bodies. The extension reconstructs the code by reading the live diff from GitHub and mapping the artifact's coordinates onto it. The exact shape is the [artifact format](/architecture/artifact-schema).
