# GitHub page snapshots

Captured 2026-12-23 from https://github.com/dortort/open-change-stack/pull/7 and its repository home, logged out, with
refresh-snapshots.mjs. Scripts, external stylesheets, images and tracking are stripped.

- pr-page.html — real GitHub PR chrome with a **real** `github-actions[bot]` sticky comment,
  captured from a live Action run on this repository. Only the payload inside the comment's
  `changestack-v1` block is swapped for the gateway sample artifact's inline envelope so it
  matches pr-page.diff; the bot comment's container, author metadata and walkthrough markup are
  GitHub's own. The e2e replaces the payload again at test time via `pageWithArtifact`. The raw
  markdown mirrored into the comment's copy controls is stripped.
- pr-page.diff — the committed `gateway.diff` fixture; the e2e routes `api.github.com`'s
  REST diff for `acme/gateway#42` to this file so it matches the artifact in the payload.
- repo-home.html — real GitHub repository home, used for the soft-navigation mount test.

Selectors in src/content/github-dom.ts are validated against these files by
test/github-dom.test.ts and e2e/mount.spec.ts; a GitHub markup change fails those after a refresh.
