# Testing

The test suite runs offline. No test needs a secret or the network: the GitHub API and the model providers are replaced by in-process fakes, and the browser tests route every request to committed fixtures. Each system invariant has at least one named test.

## Layers of tests

- **Unit tests** (Vitest) live in each package under `test/`. They cover the schema codec and diff parser, the analyzer's stages, the action's gate, inputs and publisher, and the extension's pure modules.
- **Integration tests** (`tests/integration`) run cross-package flows: a fixture diff through the analyzer, the publisher and back through the extension's hydration, asserting the round trip and the no-source-duplication rule.
- **End-to-end tests** run the built action and the built extension against fakes. The action's e2e suite is Vitest: it spawns the bundled `dist/index.mjs` as a child process against fake GitHub and model servers. The extension's e2e suite is Playwright: it loads the built extension in Chromium against snapshot pages. (The schema package also has one Playwright test, for hunk-id parity between Node and the browser.)

Run them with `pnpm test` (unit and integration) and `pnpm test:e2e` (end-to-end), or filter to one package.

## Schema parity

The hunk id and the artifact codec must behave identically in Node and in the browser, because the Action computes ids in Node and the extension recomputes them in Chromium. A Playwright test bundles the schema source, loads it in a plain Chromium page, and asserts that the hunk ids and a round-tripped artifact match the Node results. The page is served over `https` first, because `crypto.subtle` is unavailable on `about:blank`.

## Extension end-to-end snapshots

The extension's end-to-end tests do not use hand-written HTML. They run against committed snapshots of real GitHub pages, so a change to GitHub's markup shows up as a failing test after the next refresh rather than passing silently against a stale hand-made fixture.

The snapshots are:

- `pr-page.html`, a real pull request page,
- `pr-page.diff`, the committed `gateway.diff` fixture, routed as the REST diff for the pull request the tests load so it matches the artifact in the page's payload,
- `repo-home.html`, a repository home page,

with the capture date recorded in `e2e/fixtures/SNAPSHOTS.md`. The pages are stripped of scripts, external stylesheets and markup the tests do not touch, so the committed files stay small, and they are routed at a fixed origin during the test.

### Refreshing the snapshots

Snapshots are refreshed by hand with the refresh script; it is never run in CI because it needs the network:

```bash
node packages/extension/e2e/fixtures/refresh-snapshots.mjs <public-pr-url>
```

The script fetches the public pull request page and the repository home page over the network and writes `pr-page.html` and `repo-home.html`. It expects the pull request to already carry a `github-actions[bot]` sticky comment with a `changestack-v1` payload block; when none is present it fails with `no changestack-v1 payload found on <url>; the bot comment must exist`, so point it at a pull request this repository's Action has already run on. It leaves the real comment's container, author metadata and walkthrough markup untouched and swaps only the payload inside the `changestack-v1` block for the sample artifact's inline envelope, so the page decodes the same artifact the diff describes. It does not fetch the pull request's own diff: it copies the committed `gateway.diff` fixture into `pr-page.diff`. Finally it records the capture in `SNAPSHOTS.md`.

Because the selectors the extension relies on all live in one module, selector drift surfaces as a failing mount test right after a refresh.

## Screenshots

The screenshots used on the [extension pages](/guide/extension) are produced by the extension's end-to-end suite, not taken by hand. The screenshot test writes them to `docs/public/screenshots/` when run with the capture flag:

```bash
OCS_CAPTURE_SCREENSHOTS=1 pnpm --filter @open-changestack/extension screenshots
```

This keeps the images in step with the real UI.

## Documentation tests

The docs package has its own Vitest tests (`docs/test/`). They check that internal links resolve, that no published page contains unfinished-marker text, that double-brace expressions are wrapped so VitePress does not evaluate them, and that the one commercial product name the site is allowed to mention appears exactly where it should and nowhere else. Run them with `pnpm --filter @open-changestack/docs test`, and build the site with `pnpm --filter @open-changestack/docs build` before committing docs changes.
