# The Stage 0 gate

Stage 0 decides whether a pull request is worth analyzing before any model call happens. It is a pure function of the diff, the pull request labels and your configuration. Nothing it does touches the network or a model, so skipping a pull request costs nothing.

## Effective counts

The gate measures the change in **effective** terms, which excludes files it will not analyze anyway:

- binary files, and
- generated files: lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `Cargo.lock`), minified bundles (`*.min.js`), and paths marked `linguist-generated` in the base branch's `.gitattributes`.

From the remaining files it computes:

- `effective-files`: the number of them,
- `effective-lines`: their additions plus deletions,
- `effective-hunks`: the number of diff hunks across them.

These three are also exposed as [outputs](/guide/action#outputs).

::: tip The base branch decides what is generated
Whether a file counts as `linguist-generated` is read from the `.gitattributes` at the merge base, not from the pull request's own head. A pull request cannot exclude its files from analysis by editing `.gitattributes` in the same change. It can still name a file so that a file-name rule applies, for example `something.min.js`; such a file lands in the generated layer, which is labelled "not analyzed". See the [security model](/architecture/security#generated-files).
:::

## Decision order

The gate checks these conditions in order and the first match decides:

| Order | Condition | Result |
|---|---|---|
| 1 | The force label is set and present on the pull request | Run. Reason: forced via the label. |
| 2 | `always-run-paths` is set and matches the path of some effective file | Run. Reason: bypassed via an always-run-paths match. |
| 3 | No threshold is greater than zero | Run. Reason: no lower-bound thresholds configured. |
| 4 | Otherwise: evaluate the thresholds | Run or skip per the logic below. |

### Thresholds

When at least one of `min-changed-lines`, `min-files` or `min-hunks` is greater than zero, the gate checks each configured threshold against the matching effective count (lines, then files, then hunks). A single threshold passes when the actual count is greater than or equal to it.

`min-threshold-logic` combines the checks:

- `any` (the default) runs when **at least one** configured threshold is met.
- `all` runs only when **every** configured threshold is met.

A threshold left at `0` is not configured and does not take part.

### `always-run-paths`

`always-run-paths` is a newline-separated list of globs, matched with dotfiles enabled. If any effective file's path matches, the gate runs regardless of the thresholds. Use it for areas where even a small change deserves a review, such as authentication code, database migrations or CI workflows:

```yaml
always-run-paths: |
  src/auth/**
  db/migrations/**
  .github/workflows/**
```

The force label (order 1) still wins over everything, and `always-run-paths` (order 2) wins over the thresholds (order 4).

## What a skip looks like

When the gate skips a pull request, the Action sets `skipped=true` and a `skip-reason`, and no model is called and no tree-sitter grammar is loaded.

By default a skip is silent: no comment is posted. Set `comment-on-skip: true` to post a short skip notice instead. The notice names the current head and the reason, and tells the reader to apply the force label to analyze anyway.

If an earlier commit was analyzed and a walkthrough comment already exists, and a later commit now falls below the gate, the comment is replaced by a "superseded" notice so it does not show a stale analysis. The payload block is dropped in that case. This happens whether or not `comment-on-skip` is set, because leaving a stale walkthrough in place would be misleading.

## Lockfile-only pull requests

A pull request that changes only lockfiles or generated files, such as a Dependabot or Renovate update, has zero effective hunks.

With **no thresholds set**, this pull request still produces an artifact. The Action builds a single "Lockfiles & Generated Assets" layer, calls no model, posts a sticky comment with a payload, and sets `skipped=false`. The extension shows the generated layer, labelled "not analyzed", with a note to review those hunks yourself. This is deliberate: the change is recorded and reviewable even though no model saw it.

If you would rather skip such pull requests entirely, set any threshold, for example:

```yaml
min-files: "1"
```

With `min-files: "1"` a lockfile-only pull request has zero effective files, fails the gate and is skipped, with no comment unless `comment-on-skip` is set.
