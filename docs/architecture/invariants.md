# Invariants

Five properties hold across the whole system. They are not goals or guidelines; each one has named tests that fail if it is broken, on both the Action and the extension side.

## I1: Exhaustive coverage

Every hunk of the pull request diff belongs to at least one layer, on the server and in the browser. Nothing the model does, and nothing an injection attempt does, can hide a hunk.

- On the server, Stage D computes the set of hunks the model placed and adds everything it missed to a fallback "Remaining Changes" layer. Generated hunks always sit in the generated layer.
- In the browser, the extension recomputes the diff and shows any hunk no artifact layer claims in a client-side "Remaining changes" group.
- If the diff cannot be parsed safely, including a duplicate hunk id, the extension shows an error rather than a partial view, so nothing is ever presented as complete while hunks are missing.

## I2: No source duplication

Artifacts store coordinates, ids, prose, findings and diagram text. They never store file bodies.

The prose fields are bounded so they cannot become a copy of the diff. In a `note`, `rationale`, `narrative`, `explanation`, cohort `intent` or diagram title, Stage D keeps at most three lines that, trimmed, match a diff line of at least twelve characters, removes the rest, and appends `[quoted code removed]` once. The overview `summary` and its `key_points` share a single three-line budget, guarded jointly, so quoted code cannot be smuggled in by splitting it across the summary and a key point. A `suggestion_code` is code by design, so Stage D keeps it when it is within 2,000 characters and 30 lines and removes it, never truncating it, when it is longer. List fields and strings are capped at their limits. The integration tests assert that no diff line of twelve or more characters appears in the decoded artifact, the comment body or the git-ref blob, apart from a small allow-list the fixtures quote on purpose.

This is what keeps the artifact small and lets it live in a comment, and it means the artifact never becomes a second copy of your code.

## I3: Strict CSP and offline assets

Every extension runtime is bundled. There is no CDN, no remote script and no telemetry endpoint. The content security policy allows scripts only from the extension itself.

The extension contacts only `github.com` and `api.github.com`, unless you opt in to a model provider for [Ask AI](/guide/ask-ai), which adds exactly that provider's origin. It loads no remote images; the signed-in account is shown by login name only. The offline test records every request the extension makes and asserts nothing goes to any other host.

## I4: Native parity

Reviews, comments, suggestions and approvals are written to GitHub as the signed-in reviewer, through GitHub's own API, and the native pull request page keeps working.

The extension adds exactly two nodes to the page: the Change Stack tab link and the workspace container. It never moves, removes, restyles or edits GitHub's own nodes. The end-to-end test asserts that the GitHub DOM outside those two nodes is byte-identical before, during and after a review, and that a submitted review is a single native review carrying the queued threads.

## I5: Graceful degradation

Without the extension, the sticky comment is a readable Markdown walkthrough: a layer table, risk counts and a Mermaid diagram. The analysis stands on its own.

The comment is built to fit GitHub's size limits. When it would be too large, the Action drops the embedded diagram first, then trims the layer table, keeping the walkthrough readable rather than failing to post. A reader with no extension still gets a complete review in the comment.

## Why they are stated this way

These invariants are the contract between the two halves and between the system and your repository. The security-relevant ones (coverage that injection cannot defeat, no duplicated source, a locked-down extension) are revisited from the attacker's side in the [security model](/architecture/security).
