# GitHub page snapshots

Captured 2026-12-23 from https://github.com/dortort/open-change-stack/pull/1 and its repository home, logged out, with
refresh-snapshots.mjs. Scripts, external stylesheets, images and tracking are stripped.

- pr-page.html — real GitHub PR chrome. The sticky `github-actions[bot]` comment is
  **synthesized**: PR #1 has no bot comment, so its body is the gateway fixture's sticky
  walkthrough rendered through GitHub's `POST /markdown` API and placed in a clone of the
  real description comment with the author set to `github-actions[bot]`. Replace it with a
  real bot comment once the action has run on this repository.
- pr-page.diff — the committed `gateway.diff` fixture; the e2e routes `api.github.com`'s
  REST diff for `acme/gateway#42` to this file so it matches the artifact in the payload.
- repo-home.html — real GitHub repository home, used for the soft-navigation mount test.

Selectors in src/content/github-dom.ts are validated against these files by
test/github-dom.test.ts and e2e/mount.spec.ts; a GitHub markup change fails those after a refresh.
